import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import DOMPurify from "dompurify";
import { useAuth } from "contexts/AuthContext";
import { useAdmin } from "contexts/AdminContext";
import { useHearts } from "hooks/useHearts";
import { useProgress } from "hooks/useProgress";
import { calculatePercent } from "utils/progress";
import { safeEmbedVideoUrl } from "utils/safeRedirectUrl";
import { queryKeys, staleTimes } from "lib/reactQuery";
import {
  completeLesson,
  completeSection,
  fetchLessonCheckpointQuizzes,
  createLessonSection,
  deleteLessonSection,
  fetchCourseFlowState,
  fetchLearningPathCourses,
  fetchLessonsWithProgress,
  fetchExercises,
  reorderLessonSections,
  saveCourseFlowState,
  updateLessonSection,
} from "services/userService";
import { attachToken } from "services/httpClient";
import { recordFunnelEvent } from "services/analyticsService";
import MultipleChoiceExercise from "components/exercises/MultipleChoiceExercise";
import NumericExercise from "components/exercises/NumericExercise";
import DragAndDropExercise from "components/exercises/DragAndDropExercise";
import BudgetAllocationExercise from "components/exercises/BudgetAllocationExercise";
import FillInTableExercise from "components/exercises/FillInTableExercise";
import ScenarioSimulationExercise from "components/exercises/ScenarioSimulationExercise";
import MascotWithMessage from "components/common/MascotWithMessage";
import type { MascotSituation } from "hooks/useMascotMessage";
import type { LessonSection } from "./lessonEditorTypes";
import { heartsPracticeDisplayState } from "./heartsPracticeStatus";

const LessonSectionEditorPanel = React.lazy(
  () => import("./LessonSectionEditorPanel")
);
import Skeleton from "components/common/Skeleton";
import { usePreferences } from "hooks/usePreferences";
import { GlassButton } from "components/ui";
import { COURSE_TO_TOOL_CTA } from "components/tools/lessonMapping";
import LessonCheckpointQuizModal, {
  type CheckpointQuizRow,
} from "./LessonCheckpointQuizModal";
import LessonAIHelpModal, {
  type LessonAIHelpContext,
} from "./LessonAIHelpModal";
import {
  buildSkillPracticeHref,
  getToolPracticeCtaForSkill,
  isAxiosError,
  absolutizeMediaUrls,
} from "@garzoni/core";

type CourseFlowSection = {
  id: number | string;
  section?: string;
  kind?: string;
  content_type?: string;
  text_content?: string;
  video_url?: string;
  exercise_type?: string;
  exercise_data?: Record<string, unknown>;
  order?: number;
  is_completed?: boolean;
  lessonId?: number;
  lessonDetailedContent?: string;
  lessonTitle?: string;
  lessonShortDescription?: string;
  is_published?: boolean;
  title?: string;
  [key: string]: unknown;
};

type CourseFlowLesson = {
  id: number;
  title?: string;
  short_description?: string;
  detailed_content?: string;
  exercise_type?: string;
  exercise_data?: Record<string, unknown>;
  is_completed?: boolean;
  sections: CourseFlowSection[];
  is_published?: boolean;
  [key: string]: unknown;
};

type SaveState = {
  status: "idle" | "saving" | "saved" | "error";
  message: string;
};

type FlowItem =
  | {
      key: string;
      kind: "section";
      lessonId: number;
      lessonIndex: number;
      lessonTitle?: string;
      lessonShortDescription?: string;
      sectionIndex: number;
      section: CourseFlowSection;
    }
  | {
      key: string;
      kind: "lesson-text" | "lesson-exercise";
      lessonId: number;
      lessonIndex: number;
      lessonTitle?: string;
      lessonShortDescription?: string;
      isCompleted: boolean;
      lessonExerciseType?: string | null;
      lessonExerciseData?: Record<string, unknown>;
      lessonDetailedContent?: string;
    };

function resolveCheckpointLessonId(
  flowSections: FlowItem[],
  index: number,
  item: FlowItem | null
): number | null {
  if (!item) return null;
  if (item.kind === "lesson-text" || item.kind === "lesson-exercise") {
    return Number.isFinite(item.lessonId) ? item.lessonId : null;
  }
  if (item.kind !== "section") return null;
  const next = flowSections[index + 1];
  if (!next || next.lessonId !== item.lessonId) {
    return Number.isFinite(item.lessonId) ? item.lessonId : null;
  }
  return null;
}

function formatCountdown(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return "00:00";
  const totalSeconds = Math.ceil(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(
      seconds
    ).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={filled ? "text-rose-500" : "text-rose-500/25"}
      style={{ display: "block" }}
    >
      <path
        fill="currentColor"
        d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 6 4 4 6.5 4c1.74 0 3.41 1 4.22 2.44C11.09 5 12.76 4 14.5 4 17 4 19 6 19 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
      />
    </svg>
  );
}

function CourseFlowPage() {
  const { t } = useTranslation();
  const { courseId, pathId } = useParams();
  const [searchParams] = useSearchParams();
  const targetLessonId = useMemo(() => {
    const raw = searchParams.get("lessonId");
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [searchParams]);
  const courseIdNumber = useMemo(
    () => Number.parseInt(courseId ?? "0", 10),
    [courseId]
  );
  const pathIdNumber = useMemo(
    () => (pathId ? Number.parseInt(pathId, 10) : NaN),
    [pathId]
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { getAccessToken } = useAuth();
  const { preferences } = usePreferences();
  const { adminMode } = useAdmin();
  const { setCourseFlowProgress, resetCourseFlowProgress } = useProgress();

  const [lessons, setLessons] = useState<CourseFlowLesson[]>([]);
  const lessonsRef = useRef<CourseFlowLesson[]>([]);
  const [editingLessonId, setEditingLessonId] = useState<number | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<
    number | string | null
  >(null);
  const [draftSection, setDraftSection] = useState<CourseFlowSection | null>(
    null
  );
  const [saveState, setSaveState] = useState<SaveState>({
    status: "idle",
    message: "",
  });
  const [pendingAutosave, setPendingAutosave] = useState(false);

  const [flowSections, setFlowSections] = useState<FlowItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedSectionIds, setCompletedSectionIds] = useState<
    (number | string)[]
  >([]);
  const [courseComplete, setCourseComplete] = useState(false);
  // One-time "first lesson ever" celebration variant (UX plan §2.6); set from
  // the completion response that stamped first_lesson_at server-side.
  const [firstLessonCelebration, setFirstLessonCelebration] = useState<{
    bonusXp: number;
  } | null>(null);
  const [checkpointOpen, setCheckpointOpen] = useState(false);
  const [checkpointQuizzes, setCheckpointQuizzes] = useState<
    CheckpointQuizRow[]
  >([]);
  const [checkpointFetching, setCheckpointFetching] = useState(false);

  const heartsEnabled = preferences?.heartsEnabled !== false;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [didApplyInitialIndex, setDidApplyInitialIndex] = useState(false);
  const {
    refetchHearts,
    hearts,
    maxHearts,
    nextHeartInSecondsRaw,
    isOutOfHeartsModalOpen,
    setOutOfHeartsModalOpen,
    outOfHeartsUntilTs,
    lastSeenServerHeartsTs,
    decrementHeart,
    refillHeartsSafe,
    decrementHeartsMutation,
    grantHeartsMutation,
    refillHeartsMutation,
    heartsPracticeQuery,
  } = useHearts({ enabled: heartsEnabled, refetchIntervalMs: 30_000 });
  const heartsPractice = heartsPracticeDisplayState(heartsPracticeQuery.data);

  const isHeartsMutating =
    decrementHeartsMutation.isPending ||
    grantHeartsMutation.isPending ||
    refillHeartsMutation.isPending;

  useEffect(() => {
    lessonsRef.current = lessons;
  }, [lessons]);

  useEffect(() => {
    setDidApplyInitialIndex(false);
    setCourseComplete(false);
    setCurrentIndex(0);
    setOutOfHeartsModalOpen(false);
    resetCourseFlowProgress();
    setEditingLessonId(null);
    setEditingSectionId(null);
    setDraftSection(null);
  }, [courseIdNumber, resetCourseFlowProgress, setOutOfHeartsModalOpen]);

  useEffect(() => {
    attachToken(getAccessToken());
  }, [getAccessToken]);

  // Keep the immersive page fixed (prevent body scroll across all screens).
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, []);

  const {
    data: lessonsData,
    isLoading,
    error,
  } = useQuery<CourseFlowLesson[], Error>({
    queryKey: queryKeys.lessonsWithProgress(
      courseIdNumber,
      adminMode ? "admin" : "learner"
    ),
    queryFn: async () => {
      const response = await fetchLessonsWithProgress(
        courseIdNumber,
        adminMode
      );
      return response.data || [];
    },
    enabled: Number.isFinite(courseIdNumber) && courseIdNumber > 0,
  });

  const { data: exercisesData, isLoading: loadingExercises } = useQuery<
    {
      data?: Array<{
        id?: number;
        type?: string;
        exercise_data?: Record<string, unknown>;
      }>;
    },
    Error
  >({
    queryKey: queryKeys.exercises(),
    queryFn: () => fetchExercises().then((response) => response.data || []),
    enabled: adminMode,
    staleTime: staleTimes.content,
  });

  const exercises = exercisesData || [];

  const normalizeSection = useCallback(
    (section: CourseFlowSection, lessonId: number): CourseFlowSection => ({
      ...section,
      lessonId,
      text_content: section.text_content
        ? absolutizeMediaUrls(section.text_content)
        : "",
      video_url: section.video_url || "",
      exercise_data: section.exercise_data || {},
      order: section.order || 0,
      is_published:
        typeof section.is_published === "boolean" ? section.is_published : true,
    }),
    []
  );

  const normalizeLessons = useCallback(
    (lessonList: CourseFlowLesson[]) =>
      (lessonList || []).map((lesson: CourseFlowLesson) => ({
        ...lesson,
        sections: (lesson.sections || [])
          .map((section: CourseFlowSection) =>
            normalizeSection(section, lesson.id)
          )
          .sort((a, b) => (a.order || 0) - (b.order || 0)),
      })),
    [normalizeSection]
  );

  useEffect(() => {
    if (!lessonsData) return;

    const normalized = normalizeLessons(lessonsData);
    lessonsRef.current = normalized;
    setLessons(normalized);
    const completed = normalized
      .flatMap((lesson) => lesson.sections || [])
      .filter(
        (section): section is CourseFlowSection & { id: number } =>
          section.is_completed === true && typeof section.id === "number"
      )
      .map((section) => section.id);
    setCompletedSectionIds(completed);
  }, [lessonsData, normalizeLessons]);

  const { data: flowStateData, isFetched: isFlowStateFetched } = useQuery({
    queryKey: queryKeys.courseFlow(courseIdNumber),
    queryFn: () => fetchCourseFlowState(courseIdNumber).then((r) => r.data),
    enabled: Number.isFinite(courseIdNumber),
  });

  const { data: pathCourses } = useQuery({
    queryKey: queryKeys.learningPathCourses(pathIdNumber),
    queryFn: () =>
      fetchLearningPathCourses(pathIdNumber).then(
        (response) => response.data?.data || response.data || []
      ),
    enabled: Number.isFinite(pathIdNumber),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: staleTimes.content,
  });

  // Tick the countdown so it updates smoothly in the UI (local-only).
  useEffect(() => {
    if (!heartsEnabled) return;
    if (!Number.isFinite(nextHeartInSecondsRaw)) return;
    if (hearts >= maxHearts) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hearts, heartsEnabled, maxHearts, nextHeartInSecondsRaw]);

  // When the countdown hits 0, refetch once so the backend applies regen and the UI resets.
  useEffect(() => {
    if (!heartsEnabled) return;
    if (!Number.isFinite(nextHeartInSecondsRaw)) return;
    if (hearts >= maxHearts) return;
    const ms = Math.max(250, Math.ceil(nextHeartInSecondsRaw * 1000) + 250);
    const id = window.setTimeout(() => {
      refetchHearts();
    }, ms);
    return () => window.clearTimeout(id);
  }, [hearts, heartsEnabled, maxHearts, nextHeartInSecondsRaw, refetchHearts]);

  useEffect(() => {
    const items: FlowItem[] = [];

    lessons.forEach((lesson, lessonIndex) => {
      const sections = (lesson.sections || []).filter((section) => {
        if (!section) return false;
        if (adminMode) return true;
        return section.is_published ?? true;
      });

      if (!sections.length) {
        // Fallback: treat a lesson without sections as one flow item.
        const detailed = absolutizeMediaUrls(lesson.detailed_content || "");
        items.push({
          key: `lesson-${lesson.id}`,
          kind: lesson.exercise_type ? "lesson-exercise" : "lesson-text",
          lessonId: lesson.id,
          lessonIndex,
          lessonTitle: lesson.title,
          lessonShortDescription: lesson.short_description,
          isCompleted: Boolean(lesson.is_completed),
          lessonExerciseType: lesson.exercise_type || null,
          lessonExerciseData: lesson.exercise_data || {},
          lessonDetailedContent: detailed,
        });
        return;
      }

      sections.forEach((section, sectionIndex) => {
        items.push({
          key: `section-${section.id}`,
          kind: "section",
          lessonId: lesson.id,
          lessonIndex,
          lessonTitle: lesson.title,
          lessonShortDescription: lesson.short_description,
          sectionIndex,
          section,
        });
      });
    });

    setFlowSections(items);
  }, [adminMode, lessons]);

  useEffect(() => {
    if (didApplyInitialIndex) return;
    if (!flowSections.length) return;

    // If we attempted to fetch flow state (courseId is valid), wait until it completes.
    if (Number.isFinite(courseIdNumber) && !isFlowStateFetched) return;

    if (targetLessonId != null) {
      const lessonIndex = flowSections.findIndex(
        (item) => item.lessonId === targetLessonId
      );
      if (lessonIndex >= 0) {
        setCourseComplete(false);
        setCurrentIndex(lessonIndex);
        setDidApplyInitialIndex(true);
        return;
      }
    }

    const saved = Number.isFinite(flowStateData?.current_index)
      ? flowStateData.current_index
      : null;

    if (saved !== null) {
      if (saved >= flowSections.length) {
        setCourseComplete(true);
        setCurrentIndex(Math.max(0, flowSections.length - 1));
      } else {
        setCourseComplete(false);
        setCurrentIndex(Math.max(0, Math.min(saved, flowSections.length - 1)));
      }
      setDidApplyInitialIndex(true);
      return;
    }

    // Fallback: Start at first incomplete item for nicer resume behavior.
    const firstIncompleteIndex = flowSections.findIndex((item) => {
      if (item.kind === "section") {
        return !item.section?.is_completed;
      }
      return !item.isCompleted;
    });
    setCourseComplete(false);
    setCurrentIndex(firstIncompleteIndex === -1 ? 0 : firstIncompleteIndex);
    setDidApplyInitialIndex(true);
  }, [
    courseIdNumber,
    didApplyInitialIndex,
    flowSections,
    flowStateData,
    isFlowStateFetched,
    targetLessonId,
  ]);

  const completeSectionMutation = useMutation({
    mutationFn: completeSection,
    onSuccess: (_, sectionId) => {
      const normalizedId = Number(sectionId);
      if (!Number.isFinite(normalizedId)) {
        return;
      }
      setCompletedSectionIds((prev) =>
        prev.includes(normalizedId) ? prev : [...prev, normalizedId]
      );
      void recordFunnelEvent("section_completed", {
        metadata: { section_id: normalizedId, course_id: courseIdNumber },
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.progressSummary() });
      queryClient.invalidateQueries({ queryKey: queryKeys.profile() });
    },
    onError: () => toast.error(t("courses.flow.saveProgressFailed")),
  });

  const completeLessonMutation = useMutation({
    mutationFn: completeLesson,
    // lesson_completed funnel event is emitted server-side in
    // _complete_lesson_for_user (authoritative, correctly platform-attributed),
    // so it is not duplicated here.
    onSuccess: (response) => {
      // First-ever lesson (UX plan §2.6): server detects it exactly once and
      // grants the bonus XP; hold it for the completion screen's variant.
      if (response?.data?.is_first_lesson) {
        setFirstLessonCelebration({
          bonusXp: response.data.first_lesson_bonus_xp ?? 0,
        });
        recordFunnelEvent("first_lesson_celebration_view", {
          metadata: { course_id: courseIdNumber },
        });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.progressSummary() });
      queryClient.invalidateQueries({ queryKey: queryKeys.profile() });
      queryClient.invalidateQueries({ queryKey: queryKeys.missions() });
    },
    onError: () => toast.error(t("courses.flow.saveProgressFailed")),
  });

  const totalSteps = flowSections.length || 1;
  const completedSteps = courseComplete
    ? totalSteps
    : Math.min(currentIndex, totalSteps);
  const progressPercent = calculatePercent(completedSteps, totalSteps, {
    round: true,
  });

  useEffect(() => {
    setCourseFlowProgress({
      courseId: courseIdNumber,
      currentIndex,
      totalSteps,
      percent: progressPercent,
      courseComplete,
    });
  }, [
    courseComplete,
    courseIdNumber,
    currentIndex,
    progressPercent,
    setCourseFlowProgress,
    totalSteps,
  ]);

  const currentItem = flowSections[currentIndex] || null;
  const isLast = currentIndex >= flowSections.length - 1;

  // Emit lesson_started once per lesson entered, so the analytics dashboard can
  // measure signup -> first-lesson activation and lesson-by-lesson engagement.
  const startedLessonIdsRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    const lessonId = currentItem?.lessonId;
    if (!lessonId || !Number.isFinite(lessonId)) return;
    if (startedLessonIdsRef.current.has(lessonId)) return;
    startedLessonIdsRef.current.add(lessonId);
    void recordFunnelEvent("lesson_started", {
      metadata: { lesson_id: lessonId, course_id: courseIdNumber },
    });
  }, [currentItem?.lessonId, courseIdNumber]);

  const isBlocked = !adminMode && heartsEnabled && hearts <= 0;

  const snapshotLessons = useCallback(
    () =>
      lessonsRef.current.map((lesson) => ({
        ...lesson,
        sections: (lesson.sections || []).map((section) => ({ ...section })),
      })),
    []
  );

  const updateLessonSections = useCallback(
    (
      lessonId: number,
      updater: (sections: CourseFlowSection[]) => CourseFlowSection[]
    ) => {
      setLessons((prev) =>
        prev.map((lesson) =>
          lesson.id === lessonId
            ? { ...lesson, sections: updater(lesson.sections || []) }
            : lesson
        )
      );
    },
    []
  );

  const beginEditingSection = (
    lessonId: number | null,
    section: CourseFlowSection | null
  ) => {
    setEditingLessonId(lessonId);
    setEditingSectionId(section?.id ?? null);
    setDraftSection(
      section ? { ...section, lessonId: lessonId ?? undefined } : null
    );
    setPendingAutosave(false);
    setSaveState({ status: "idle", message: "" });
  };

  const updateDraftSection = (updates: Partial<CourseFlowSection>) => {
    let didUpdate = false;
    setDraftSection((previous) => {
      if (!previous || previous.lessonId === undefined) return previous;
      didUpdate = true;
      const next = { ...previous, ...updates };
      updateLessonSections(previous.lessonId, (sections) =>
        sections.map((section) =>
          section.id === previous.id ? { ...section, ...updates } : section
        )
      );
      return next;
    });
    if (didUpdate) {
      setPendingAutosave(true);
    }
  };

  const saveSectionToServer = useCallback(
    async (
      sectionPayload: CourseFlowSection,
      { silent = false }: { silent?: boolean } = {}
    ) => {
      if (!sectionPayload?.lessonId || typeof sectionPayload.id !== "number") {
        return;
      }

      setSaveState({
        status: "saving",
        message: silent ? "" : t("courses.flow.savingChanges"),
      });

      try {
        const response = await updateLessonSection(
          sectionPayload.lessonId,
          sectionPayload.id,
          {
            title: sectionPayload.title,
            content_type: sectionPayload.content_type,
            text_content: sectionPayload.text_content,
            video_url: sectionPayload.video_url,
            exercise_type: sectionPayload.exercise_type,
            exercise_data: sectionPayload.exercise_data,
            is_published: sectionPayload.is_published,
            order: sectionPayload.order,
          }
        );

        const normalized = normalizeSection(
          response.data,
          sectionPayload.lessonId
        );
        updateLessonSections(sectionPayload.lessonId, (sections) =>
          sections.map((section) =>
            section.id === normalized.id ? normalized : section
          )
        );
        setDraftSection(normalized);
        setSaveState({
          status: "saved",
          message: silent ? "" : t("shared.saved"),
        });
      } catch (err) {
        console.error("Failed to save section", err);
        setSaveState({
          status: "error",
          message: t("courses.flow.couldNotSaveChanges"),
        });
      }
    },
    [normalizeSection, t, updateLessonSections]
  );

  const handleAddSection = async (lessonId: number) => {
    const tempId = `temp-${Date.now()}`;
    const previousSnapshot = snapshotLessons();
    const existingSections =
      lessonsRef.current.find((lesson) => lesson.id === lessonId)?.sections ||
      [];

    const newSection = {
      id: tempId,
      lessonId,
      title: t("courses.flow.newSection"),
      content_type: "text",
      text_content: "",
      video_url: "",
      exercise_type: "",
      exercise_data: {},
      order: existingSections.length + 1,
      is_published: false,
    };

    updateLessonSections(lessonId, (sections) =>
      [...sections, newSection].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    );
    beginEditingSection(lessonId, newSection);

    try {
      const response = await createLessonSection(lessonId, newSection);
      const normalized = normalizeSection(response.data, lessonId);
      updateLessonSections(lessonId, (sections) =>
        sections.map((section) =>
          section.id === tempId ? normalized : section
        )
      );
      setDraftSection(normalized);
      setEditingSectionId(normalized.id);
    } catch (err) {
      console.error("Failed to create section", err);
      setLessons(previousSnapshot);
      setSaveState({
        status: "error",
        message: t("courses.flow.couldNotCreateSection"),
      });
      beginEditingSection(null, null);
    }
  };

  const handleDeleteSection = async (
    lessonId: number,
    sectionId: number | string
  ) => {
    const previousSnapshot = snapshotLessons();
    updateLessonSections(lessonId, (sections) =>
      sections.filter((section) => section.id !== sectionId)
    );

    try {
      await deleteLessonSection(lessonId, sectionId);

      if (editingSectionId === sectionId) {
        beginEditingSection(null, null);
      }
    } catch (err) {
      console.error("Failed to delete section", err);
      setLessons(previousSnapshot);
      setSaveState({
        status: "error",
        message: t("courses.flow.failedToDeleteSection"),
      });
    }
  };

  const handleReorderSection = async (
    lessonId: number,
    sectionId: number | string,
    direction: "up" | "down"
  ) => {
    const previousSnapshot = snapshotLessons();
    const lesson = lessonsRef.current.find((item) => item.id === lessonId);

    if (!lesson) return;

    const sections = (lesson.sections || []).map((section) => ({ ...section }));
    const currentIndexInLesson = sections.findIndex(
      (section) => section.id === sectionId
    );
    const offset = direction === "up" ? -1 : 1;
    const targetIndex = currentIndexInLesson + offset;

    if (
      currentIndexInLesson === -1 ||
      targetIndex < 0 ||
      targetIndex >= sections.length
    ) {
      return;
    }

    [sections[currentIndexInLesson], sections[targetIndex]] = [
      sections[targetIndex],
      sections[currentIndexInLesson],
    ];

    const reordered = sections.map((section, index) => ({
      ...section,
      order: index + 1,
    }));

    updateLessonSections(lessonId, () => reordered);

    try {
      await reorderLessonSections(
        lessonId,
        reordered.map((section) => section.id)
      );
    } catch (err) {
      console.error("Failed to reorder sections", err);
      setLessons(previousSnapshot);
      setSaveState({
        status: "error",
        message: t("courses.flow.couldNotUpdateOrdering"),
      });
    }
  };

  const handleManualSave = () => {
    if (draftSection && typeof draftSection.id === "number") {
      saveSectionToServer(draftSection);
    }
  };

  const handlePublishToggle = () => {
    if (draftSection) {
      updateDraftSection({ is_published: !draftSection.is_published });
    }
  };

  useEffect(() => {
    if (!adminMode || !draftSection || typeof draftSection.id !== "number") {
      return undefined;
    }

    if (!pendingAutosave) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setPendingAutosave(false);
      saveSectionToServer(draftSection, { silent: true });
    }, 900);

    return () => clearTimeout(timer);
  }, [adminMode, draftSection, pendingAutosave, saveSectionToServer]);

  const goNext = useCallback(() => {
    setCurrentIndex((prev) => {
      const next = Math.min(prev + 1, Math.max(0, flowSections.length - 1));
      return next;
    });
  }, [flowSections.length]);

  const flowSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedFlowKeyRef = useRef<string | null>(null);
  const lastQueuedFlowKeyRef = useRef<string | null>(null);

  const persistFlowIndex = useCallback(
    async (indexOverride: number | null = null) => {
      if (!Number.isFinite(courseIdNumber) || !flowSections.length) return;
      const indexToSave =
        typeof indexOverride === "number"
          ? indexOverride
          : courseComplete
            ? flowSections.length
            : currentIndex;
      await saveCourseFlowState(courseIdNumber, indexToSave);
      lastSavedFlowKeyRef.current = `${courseIdNumber}:${indexToSave}`;
    },
    [courseComplete, courseIdNumber, currentIndex, flowSections.length]
  );

  useEffect(() => {
    if (!didApplyInitialIndex) return;
    if (!Number.isFinite(courseIdNumber)) return;
    if (!flowSections.length) return;

    const indexToSave = courseComplete ? flowSections.length : currentIndex;
    const key = `${courseIdNumber}:${indexToSave}`;

    // If we've already saved or already queued this exact value, do nothing.
    if (lastSavedFlowKeyRef.current === key) return;
    if (lastQueuedFlowKeyRef.current === key) return;

    if (flowSaveTimerRef.current) {
      clearTimeout(flowSaveTimerRef.current);
    }

    lastQueuedFlowKeyRef.current = key;
    flowSaveTimerRef.current = setTimeout(async () => {
      try {
        await saveCourseFlowState(courseIdNumber, indexToSave);
        lastSavedFlowKeyRef.current = key;
      } catch {
        // ignore autosave errors
      } finally {
        // Only clear if nothing newer was queued.
        if (lastQueuedFlowKeyRef.current === key) {
          lastQueuedFlowKeyRef.current = null;
        }
      }
    }, 2000);

    return () => {
      if (flowSaveTimerRef.current) clearTimeout(flowSaveTimerRef.current);
    };
  }, [
    courseComplete,
    courseIdNumber,
    currentIndex,
    didApplyInitialIndex,
    flowSections.length,
  ]);

  // If the flow length changes (publish toggle, delete, reorder), keep the index valid.
  useEffect(() => {
    setCurrentIndex((prev) => {
      if (!flowSections.length) return 0;
      return Math.max(0, Math.min(prev, flowSections.length - 1));
    });
  }, [flowSections.length]);

  const handleExit = async () => {
    try {
      await persistFlowIndex();
    } catch {
      // ignore
    } finally {
      navigate("/all-topics");
    }
  };

  const handleFinishCourse = async () => {
    try {
      await persistFlowIndex(flowSections.length);
    } catch {
      // ignore
    } finally {
      navigate(`/quiz/${courseId}`);
    }
  };

  const handleGoToPathCourses = async () => {
    try {
      await persistFlowIndex();
    } catch {
      // ignore
    } finally {
      if (Number.isFinite(pathIdNumber)) {
        navigate(`/courses/${pathIdNumber}`);
      } else {
        navigate("/all-topics");
      }
    }
  };

  const handleGoToAllTopicsPath = async () => {
    try {
      await persistFlowIndex();
    } catch {
      // ignore
    } finally {
      if (Number.isFinite(pathIdNumber)) {
        sessionStorage.setItem("scrollToPathId", String(pathIdNumber));
      }
      navigate("/all-topics");
    }
  };

  const nextCourseIdInPath = useMemo(() => {
    if (!Number.isFinite(pathIdNumber)) return null;
    const list = Array.isArray(pathCourses) ? pathCourses : [];
    const index = list.findIndex((course) => course?.id === courseIdNumber);
    if (index === -1) return null;
    return list[index + 1]?.id ?? null;
  }, [courseIdNumber, pathCourses, pathIdNumber]);

  const coursePracticeSkill = useMemo(() => {
    const list = Array.isArray(pathCourses) ? pathCourses : [];
    const currentCourse = list.find((course) => course?.id === courseIdNumber);
    const lessonCategory = lessons
      .map((lesson) => lesson.exercise_data?.category)
      .find(
        (category): category is string =>
          typeof category === "string" && category.trim().length > 0
      );
    return String(currentCourse?.title || lessonCategory || "").trim();
  }, [courseIdNumber, lessons, pathCourses]);

  const handleGoToCourse = useCallback(
    async (nextCourseId: number, flowIndexOverride: number | null = null) => {
      if (!nextCourseId) return;
      try {
        if (typeof flowIndexOverride === "number") {
          await persistFlowIndex(flowIndexOverride);
        } else {
          await persistFlowIndex();
        }
      } catch {
        // ignore
      }

      const destination = Number.isFinite(pathIdNumber)
        ? `/courses/${pathIdNumber}/lessons/${nextCourseId}/flow`
        : `/lessons/${nextCourseId}/flow`;

      navigate(destination);
    },
    [navigate, pathIdNumber, persistFlowIndex]
  );

  // Real AI intervention on repeat wrong answers: tracks CONSECUTIVE wrong
  // attempts on the current exercise (resets on exercise change or a correct
  // answer). On the 2nd consecutive wrong attempt we show an in-context
  // "rescue" modal instead of immediately spending a heart — the heart
  // decrement for that attempt is deferred until the modal is dismissed, so
  // it reads as a rescue rather than a consolation prize.
  const wrongStreakRef = useRef<{ index: number | null; count: number }>({
    index: null,
    count: 0,
  });
  const pendingHeartDecrementRef = useRef(false);
  const [aiHelpOpen, setAiHelpOpen] = useState(false);
  const [aiHelpContext, setAiHelpContext] =
    useState<LessonAIHelpContext | null>(null);

  useEffect(() => {
    wrongStreakRef.current = { index: currentIndex, count: 0 };
  }, [currentIndex]);

  const handleAiHelpDismiss = useCallback(() => {
    setAiHelpOpen(false);
    setAiHelpContext(null);
    if (pendingHeartDecrementRef.current) {
      pendingHeartDecrementRef.current = false;
      decrementHeart();
    }
  }, [decrementHeart]);

  const attemptMascotTimeoutRef = useRef<number | null>(null);
  const mascotHideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [mascotRotationKey, setMascotRotationKey] = useState(0);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const [attemptMascotSituation, setAttemptMascotSituation] =
    useState<MascotSituation | null>(null);
  const [sectionInsight, setSectionInsight] = useState<string>("");

  // Hide mascot after a few seconds (only shown when user completes a section)
  const MASCOT_VISIBLE_MS = 5000;
  useEffect(() => {
    if (!sectionInsight) return;
    if (mascotHideTimeoutRef.current)
      clearTimeout(mascotHideTimeoutRef.current);
    mascotHideTimeoutRef.current = setTimeout(() => {
      setSectionInsight("");
      mascotHideTimeoutRef.current = null;
    }, MASCOT_VISIBLE_MS);
    return () => {
      if (mascotHideTimeoutRef.current) {
        clearTimeout(mascotHideTimeoutRef.current);
        mascotHideTimeoutRef.current = null;
      }
    };
  }, [sectionInsight]);

  // Keep mascot stable per lesson (avoid switching owl/bull/bear when mood changes).
  const stableLessonMascot = useMemo<"owl" | "bull" | "bear">(() => {
    const lessonId = currentItem?.lessonId;
    if (!lessonId) return "owl";
    const n = Math.abs(Math.floor(Number(lessonId)));
    const idx = n % 3;
    return idx === 0 ? "owl" : idx === 1 ? "bull" : "bear";
  }, [currentItem?.lessonId]);
  const clearAttemptMascotSituation = useCallback(() => {
    if (attemptMascotTimeoutRef.current) {
      window.clearTimeout(attemptMascotTimeoutRef.current);
      attemptMascotTimeoutRef.current = null;
    }
    setAttemptMascotSituation(null);
  }, []);

  const pulseAttemptMascot = useCallback((correct: boolean) => {
    if (attemptMascotTimeoutRef.current) {
      window.clearTimeout(attemptMascotTimeoutRef.current);
    }
    setMascotRotationKey((n) => n + 1);
    setAttemptMascotSituation(
      correct ? "lesson_exercise_correct" : "lesson_exercise_incorrect"
    );
    attemptMascotTimeoutRef.current = window.setTimeout(() => {
      setAttemptMascotSituation(null);
      attemptMascotTimeoutRef.current = null;
    }, 3500);
  }, []);

  const handleAttempt = useCallback(
    ({ correct }: { correct: boolean }) => {
      pulseAttemptMascot(correct);

      const prevStreak = wrongStreakRef.current;
      const sameExercise = prevStreak.index === currentIndex;
      const nextCount = correct ? 0 : (sameExercise ? prevStreak.count : 0) + 1;
      wrongStreakRef.current = { index: currentIndex, count: nextCount };

      if (correct) return;

      // Mirrors the original gating: only spend/rescue a heart when hearts
      // are actually in play for this learner.
      const heartAtStake = !adminMode && heartsEnabled;
      if (!heartAtStake) return;

      const shouldTriggerAiHelp = nextCount === 2;
      const section =
        currentItem?.kind === "section" ? currentItem.section : null;

      if (shouldTriggerAiHelp && section?.exercise_data) {
        const data = section.exercise_data;
        const question =
          typeof data.question === "string" ? data.question : null;
        if (question) {
          setAiHelpContext({
            question,
            exerciseType: section.exercise_type,
            correctAnswer: data.correctAnswer,
            skill: typeof data.skill === "string" ? data.skill : null,
            exerciseId: section.id,
          });
          setAiHelpOpen(true);
          // Defer this attempt's heart loss until the learner dismisses the
          // rescue modal — see handleAiHelpDismiss.
          pendingHeartDecrementRef.current = true;
          return;
        }
      }

      decrementHeart();
    },
    [
      adminMode,
      currentIndex,
      currentItem,
      decrementHeart,
      heartsEnabled,
      pulseAttemptMascot,
    ]
  );

  useEffect(() => {
    return () => {
      if (attemptMascotTimeoutRef.current)
        window.clearTimeout(attemptMascotTimeoutRef.current);
      if (mascotHideTimeoutRef.current) {
        clearTimeout(mascotHideTimeoutRef.current);
        mascotHideTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    clearAttemptMascotSituation();
  }, [currentIndex, clearAttemptMascotSituation]);

  const scrollToTop = useCallback(() => {
    const el = contentScrollRef.current;
    if (el) {
      el.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    }
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, []);

  const handleNavigateForward = useCallback(() => {
    scrollToTop();
    if (isLast) {
      if (nextCourseIdInPath) {
        handleGoToCourse(nextCourseIdInPath, flowSections.length);
        return;
      }
      setCourseComplete(true);
      return;
    }
    goNext();
  }, [
    goNext,
    handleGoToCourse,
    isLast,
    nextCourseIdInPath,
    flowSections.length,
    scrollToTop,
    setCourseComplete,
  ]);

  const maybeCheckpointThenContinue = useCallback(
    async (lessonId: number | null) => {
      if (adminMode) {
        handleNavigateForward();
        return;
      }
      if (lessonId == null || !Number.isFinite(lessonId)) {
        handleNavigateForward();
        return;
      }
      setCheckpointFetching(true);
      try {
        const res = await fetchLessonCheckpointQuizzes(lessonId);
        const raw = Array.isArray(res.data) ? res.data : [];
        const rows: CheckpointQuizRow[] = raw
          .map((q: Record<string, unknown>) => ({
            id: Number(q.id),
            title: String(q.title ?? ""),
            question: String(q.question ?? ""),
            choices: (q.choices as { text: string }[]) ?? [],
            correct_answer: String(q.correct_answer ?? ""),
            is_completed: Boolean(q.is_completed),
          }))
          .filter((q) => Number.isFinite(q.id));
        const pending = rows.filter((q) => !q.is_completed);
        if (pending.length === 0) {
          handleNavigateForward();
          return;
        }
        setCheckpointQuizzes(pending);
        setCheckpointOpen(true);
      } catch {
        toast.error(t("courses.flow.checkpointLoadFailed"));
        handleNavigateForward();
      } finally {
        setCheckpointFetching(false);
      }
    },
    [adminMode, handleNavigateForward, t]
  );

  const completeCurrent = useCallback(
    async (stay = false) => {
      const item = currentItem;
      const idx = currentIndex;
      const sectionsSnap = flowSections;
      if (!item) return;
      if (isBlocked) return;

      const checkpointLessonId = resolveCheckpointLessonId(
        sectionsSnap,
        idx,
        item
      );

      clearAttemptMascotSituation();
      setMascotRotationKey((n) => n + 1);

      try {
        if (item.kind === "section") {
          const sectionId = item.section?.id;
          const sectionIdNum =
            typeof sectionId === "number" ? sectionId : Number(sectionId);
          if (Number.isFinite(sectionIdNum)) {
            await completeSectionMutation.mutateAsync(sectionIdNum);
            setSectionInsight(
              t("courses.flow.skillInsightSection", {
                section: item.section?.title || t("courses.flow.thisSection"),
              })
            );
          }
        } else {
          const lessonId = item.lessonId;
          const lessonIdNum =
            typeof lessonId === "number" ? lessonId : Number(lessonId);
          if (Number.isFinite(lessonIdNum)) {
            await completeLessonMutation.mutateAsync(lessonIdNum);
            setSectionInsight(
              t("courses.flow.skillInsightLesson", {
                lesson: item.lessonTitle || t("courses.flow.thisLesson"),
              })
            );
          }
        }
      } catch {
        toast.error(t("courses.flow.saveProgressFailed"));
        return;
      }

      if (!stay) await maybeCheckpointThenContinue(checkpointLessonId);
    },
    [
      clearAttemptMascotSituation,
      completeLessonMutation,
      completeSectionMutation,
      currentIndex,
      currentItem,
      flowSections,
      isBlocked,
      maybeCheckpointThenContinue,
      t,
    ]
  );

  const handleCompleteCurrent = useCallback(
    () => completeCurrent(),
    [completeCurrent]
  );

  // A right answer with something to explain waits for Continue, as on mobile.
  const handleExerciseComplete = useCallback(() => {
    const explanation =
      currentItem?.kind === "section"
        ? currentItem.section?.exercise_data?.explanation
        : null;
    return completeCurrent(
      typeof explanation === "string" && Boolean(explanation.trim())
    );
  }, [completeCurrent, currentItem]);

  const heartCountdownMs = useMemo(() => {
    if (!heartsEnabled) return null;
    if (!Number.isFinite(nextHeartInSecondsRaw)) return null;
    if (hearts >= maxHearts) return 0;

    // If we're out of hearts, prefer the cross-tab synced "blocked until" timestamp.
    if (
      hearts <= 0 &&
      outOfHeartsUntilTs !== null &&
      Number.isFinite(outOfHeartsUntilTs)
    ) {
      return Math.max(0, outOfHeartsUntilTs - nowMs);
    }

    // Otherwise compute based on when we last saw the server payload.
    if (
      lastSeenServerHeartsTs !== null &&
      Number.isFinite(lastSeenServerHeartsTs)
    ) {
      const targetTs =
        lastSeenServerHeartsTs + Math.ceil(nextHeartInSecondsRaw * 1000);
      return Math.max(0, targetTs - nowMs);
    }

    // Fallback (no server timestamp yet): just render the raw value.
    return Math.max(0, Math.ceil(nextHeartInSecondsRaw * 1000));
  }, [
    heartsEnabled,
    hearts,
    lastSeenServerHeartsTs,
    maxHearts,
    nowMs,
    nextHeartInSecondsRaw,
    outOfHeartsUntilTs,
  ]);

  const currentLesson = useMemo(
    () => lessons.find((lesson) => lesson.id === currentItem?.lessonId) || null,
    [currentItem?.lessonId, lessons]
  );

  const currentLessonSections = currentLesson?.sections || [];
  const currentSectionIndex = currentLessonSections.findIndex(
    (section) =>
      section.id ===
      (currentItem?.kind === "section" ? currentItem.section?.id : undefined)
  );
  const currentSection =
    currentItem?.kind === "section" ? currentItem.section : null;

  const { sanitizedSectionHtml, recommendedVideoUrl } = useMemo(() => {
    if (!currentItem || currentItem.kind !== "section") {
      return {
        sanitizedSectionHtml: null as string | null,
        recommendedVideoUrl: "",
      };
    }
    const raw = currentItem.section?.text_content || "";
    if (!raw) {
      return {
        sanitizedSectionHtml: null as string | null,
        recommendedVideoUrl: "",
      };
    }
    // If author pasted a "Recommended Video" block into the text section, split it out
    const match = raw.match(/Recommended Video:?[\s\S]*$/i);
    let body = raw;
    let videoUrl = "";
    if (match) {
      body = raw.slice(0, match.index).trimEnd();
      const block = match[0];
      // Grab the first HTTP(S) URL in the block (typically a YouTube link)
      const urlMatch = block.match(/https?:\/\/\S+/i);
      if (urlMatch) {
        videoUrl = urlMatch[1];
      }
    }
    const html = body ? DOMPurify.sanitize(body) : null;
    return {
      sanitizedSectionHtml: html,
      recommendedVideoUrl: safeEmbedVideoUrl(videoUrl) || "",
    };
  }, [currentItem]);

  const sanitizedLessonDetailHtml = useMemo(() => {
    if (!currentItem || currentItem.kind === "section") return null;
    return DOMPurify.sanitize(
      currentItem.lessonDetailedContent || t("courses.flow.noLessonContent")
    );
  }, [currentItem, t]);

  const headerText = useMemo(() => {
    if (!currentItem) return null;
    return {
      title: currentItem.lessonTitle || t("courses.flow.lessonFallback"),
      subtitle: currentItem.lessonShortDescription || "",
    };
  }, [currentItem, t]);

  const renderSectionBody = () => {
    if (!currentItem) return null;

    if (currentItem.kind === "section") {
      const section = currentItem.section;
      const isCompleted = completedSectionIds.includes(section.id);

      if (section.content_type === "text" && section.text_content) {
        return (
          <div className="space-y-4">
            <div
              className="prose max-w-none whitespace-pre-line text-content-primary prose-headings:text-content-primary prose-strong:text-content-primary dark:prose-invert"
              dangerouslySetInnerHTML={{
                __html: sanitizedSectionHtml || "",
              }}
            />
            {recommendedVideoUrl && (
              <div className="rounded-2xl border border-[color:var(--color-border-default)] bg-surface-card p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-content-muted">
                  {t("courses.flow.recommendedVideo")}
                </p>
                <div className="mt-2 overflow-hidden rounded-xl border border-[color:var(--color-border-default)] bg-black/10 shadow-inner">
                  <div className="aspect-video">
                    <iframe
                      src={recommendedVideoUrl.replace(/watch\\?v=/, "embed/")}
                      title={section.title}
                      allowFullScreen
                      loading="lazy"
                      className="h-full w-full border-0"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      }

      const safeSectionVideoUrl = safeEmbedVideoUrl(section.video_url);
      if (section.content_type === "video" && safeSectionVideoUrl) {
        const getYouTubeId = (url: string) => {
          const regExp =
            /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
          const match = url.match(regExp);
          return match && match[2].length === 11 ? match[2] : null;
        };

        return (
          <div className="overflow-hidden rounded-2xl border border-[color:var(--color-border-default)] bg-black/10 shadow-inner">
            <div className="aspect-video">
              {safeSectionVideoUrl.includes("youtube.com") ||
              safeSectionVideoUrl.includes("youtu.be") ? (
                <iframe
                  src={`https://www.youtube.com/embed/${getYouTubeId(
                    safeSectionVideoUrl
                  )}`}
                  title={section.title}
                  allowFullScreen
                  loading="lazy"
                  className="h-full w-full border-0"
                />
              ) : (
                <video controls className="h-full w-full">
                  <source src={safeSectionVideoUrl} type="video/mp4" />
                  <track
                    kind="captions"
                    src=""
                    label="No captions available"
                    default
                  />
                  {t("courses.flow.videoNotSupported")}
                </video>
              )}
            </div>
          </div>
        );
      }

      if (section.content_type === "exercise" && section.exercise_data) {
        return (
          <div className="space-y-4">
            {section.exercise_type === "drag-and-drop" && (
              <DragAndDropExercise
                data={section.exercise_data}
                exerciseId={section.id}
                isCompleted={isCompleted}
                onAttempt={handleAttempt}
                onComplete={handleExerciseComplete}
                disabled={isBlocked || isHeartsMutating}
              />
            )}
            {section.exercise_type === "multiple-choice" && (
              <MultipleChoiceExercise
                data={section.exercise_data}
                exerciseId={section.id}
                isCompleted={isCompleted}
                onAttempt={handleAttempt}
                onComplete={handleExerciseComplete}
                disabled={isBlocked || isHeartsMutating}
              />
            )}
            {section.exercise_type === "budget-allocation" && (
              <BudgetAllocationExercise
                data={section.exercise_data}
                exerciseId={section.id}
                isCompleted={isCompleted}
                onAttempt={handleAttempt}
                onComplete={handleExerciseComplete}
                disabled={isBlocked || isHeartsMutating}
              />
            )}
            {section.exercise_type === "fill-in-table" && (
              <FillInTableExercise
                data={section.exercise_data}
                exerciseId={section.id}
                isCompleted={isCompleted}
                onAttempt={handleAttempt}
                onComplete={handleExerciseComplete}
                disabled={isBlocked || isHeartsMutating}
              />
            )}
            {section.exercise_type === "scenario-simulation" && (
              <ScenarioSimulationExercise
                data={section.exercise_data}
                exerciseId={section.id}
                isCompleted={isCompleted}
                onAttempt={handleAttempt}
                onComplete={handleExerciseComplete}
                disabled={isBlocked || isHeartsMutating}
              />
            )}
            {section.exercise_type === "numeric" && (
              <NumericExercise
                data={section.exercise_data}
                exerciseId={section.id}
                isCompleted={isCompleted}
                onAttempt={handleAttempt}
                onComplete={handleExerciseComplete}
                disabled={isBlocked || isHeartsMutating}
              />
            )}
            {section.text_content && (
              <div
                className="prose max-w-none text-content-muted dark:prose-invert"
                dangerouslySetInnerHTML={{
                  __html: sanitizedSectionHtml || "",
                }}
              />
            )}
          </div>
        );
      }

      return (
        <div className="rounded-2xl border border-[color:var(--color-border-default)] bg-surface-page px-5 py-5 text-sm text-content-muted">
          {t("courses.flow.noSectionContent")}
        </div>
      );
    }

    // lesson fallback item
    if (currentItem.kind === "lesson-exercise") {
      return (
        <div className="space-y-4">
          <div className="app-callout text-[color:var(--color-brand-primary-hover)]">
            {t("courses.flow.legacyExerciseFormat")}
          </div>
          <div className="rounded-2xl border border-[color:var(--color-border-default)] bg-surface-page px-5 py-5 text-sm text-content-muted">
            {t("courses.flow.unsupportedExerciseType", {
              type: currentItem.lessonExerciseType,
            })}
          </div>
        </div>
      );
    }

    return (
      <div
        className="prose max-w-none text-content-primary dark:prose-invert"
        dangerouslySetInnerHTML={{
          __html: sanitizedLessonDetailHtml || "",
        }}
      />
    );
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface-page">
        <div className="mx-auto w-full max-w-4xl px-6 pb-16 pt-24">
          <div className="space-y-4">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-48 w-full rounded-2xl" />
            <Skeleton className="h-48 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    // A paid path answers 403 + required_plan (e.g. a free signup arriving from a public lesson).
    const upgradeRequired =
      isAxiosError(error) && error.response?.status === 403;
    const requiredPlan = isAxiosError(error)
      ? error.response?.data?.required_plan
      : null;
    return (
      <div className="min-h-screen bg-surface-page px-6 py-16">
        <div className="mx-auto w-full max-w-3xl">
          <div className="rounded-2xl border border-[color:var(--color-state-error)]/40 bg-[color:var(--color-state-error)]/10 px-5 py-6 text-sm text-[color:var(--color-state-error)] shadow-inner shadow-[color:var(--color-state-error)]/10">
            {upgradeRequired
              ? t("courses.coursePage.upgradeToAccess", {
                  plan: requiredPlan === "pro" ? "Pro" : "Plus",
                })
              : error?.message || t("courses.flow.loadError")}
          </div>
          {upgradeRequired && (
            <button
              type="button"
              className="app-cta-btn mt-6 !w-auto px-4 py-2 !h-auto text-xs"
              onClick={() => navigate("/subscriptions")}
            >
              {t("shared.upgrade")}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate("/all-topics")}
            className="mt-6 rounded-full border border-[color:var(--color-border-default)] px-5 py-2 text-sm font-semibold text-content-muted hover:border-[#2a7347]/50 hover:text-[color:var(--color-brand-primary-hover)]"
          >
            {t("courses.flow.backToDashboard")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden bg-surface-page flex flex-col">
      {/* Top bar */}
      <div className="flex-none border-b border-border bg-surface-page/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4">
          {/* X (left) */}
          <button
            type="button"
            onClick={handleExit}
            aria-label={t("courses.flow.exitCourse")}
            className="inline-flex items-center justify-center rounded-full border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-content-muted shadow-sm transition hover:border-[#2a7347]/50 hover:text-[color:var(--color-brand-primary-hover)] focus:outline-none focus:ring-2 focus:ring-[#2a7347]/30"
          >
            ✕
          </button>

          {/* Progress (middle) */}
          <div className="flex-1 min-w-0">
            <div className="mx-auto w-full max-w-[560px]">
              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-content-muted">
                <span>{t("shared.progress")}</span>
                <span>
                  {completedSteps}/{totalSteps}
                </span>
              </div>
              <div
                className="app-progress-track"
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t("courses.flow.progressAria", {
                  percent: progressPercent,
                })}
              >
                <div
                  className="app-progress-fill"
                  style={{
                    width: `${progressPercent}%`,
                    transition: "width 0.3s ease",
                  }}
                />
              </div>
            </div>
          </div>

          {/* Hearts (right) */}
          <div className="flex min-w-[140px] items-center justify-end gap-3">
            <div
              className="flex items-center gap-1"
              aria-label={t("courses.flow.heartsAria", {
                hearts,
                max: maxHearts,
              })}
              role="status"
            >
              {Array.from({ length: maxHearts }).map((_, idx) => (
                <span key={idx} aria-hidden="true">
                  <HeartIcon filled={idx < hearts} />
                </span>
              ))}
            </div>
            <div className="hidden flex-col sm:flex items-end">
              <span className="text-xs font-semibold text-content-muted">
                {hearts >= maxHearts
                  ? t("courses.flow.full")
                  : t("courses.flow.nextIn", {
                      time: formatCountdown(heartCountdownMs),
                    })}
              </span>
              {hearts <= 1 && (
                <span className="text-[11px] text-rose-600">
                  {t("courses.flow.heartsLow")}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Content (scrolls internally; page stays fixed) */}
      <div
        ref={contentScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
      >
        <div className="mx-auto w-full max-w-5xl px-4 pb-28 pt-6 sm:px-6 sm:pt-10 lg:pb-24">
          {courseComplete && (
            <div className="app-card app-card--pad-lg text-center">
              <div className="flex flex-col items-center gap-2">
                <span className="app-eyebrow">
                  {t("courses.flow.courseCompleteMascot")}
                </span>
              </div>
              <h1 className="app-display mt-4 text-4xl text-content-primary">
                {firstLessonCelebration
                  ? t("courses.flow.firstLessonTitle")
                  : t("courses.flow.courseComplete")}
              </h1>
              <p className="mt-2 text-sm text-content-muted">
                {firstLessonCelebration
                  ? t("courses.flow.firstLessonSubtitle", {
                      bonus: firstLessonCelebration.bonusXp,
                    })
                  : t("courses.flow.courseCompleteSubtitle")}
              </p>
              {(() => {
                const cta = COURSE_TO_TOOL_CTA[courseIdNumber];
                const fallbackCta =
                  getToolPracticeCtaForSkill(coursePracticeSkill);
                const toolUrl = cta?.toolUrl || fallbackCta?.webToolUrl;
                if (!toolUrl) return null;
                return (
                  <div className="mt-6 rounded-2xl border border-[color:var(--color-border-default)] bg-surface-card/50 px-5 py-4 text-center">
                    <p className="text-sm text-content-muted mb-3">
                      Want to see this in action?
                    </p>
                    <GlassButton
                      variant="active"
                      size="lg"
                      onClick={() => navigate(toolUrl)}
                    >
                      {cta?.ctaText ||
                        fallbackCta?.ctaText ||
                        "Put it to practice"}
                    </GlassButton>
                  </div>
                );
              })()}
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {coursePracticeSkill ? (
                  <GlassButton
                    variant="ghost"
                    size="xl"
                    onClick={() =>
                      navigate(
                        buildSkillPracticeHref(
                          coursePracticeSkill,
                          "lesson_complete_practice"
                        )
                      )
                    }
                  >
                    Test what you learned
                  </GlassButton>
                ) : null}
                {nextCourseIdInPath ? (
                  <GlassButton
                    variant="active"
                    size="xl"
                    onClick={() =>
                      handleGoToCourse(nextCourseIdInPath, flowSections.length)
                    }
                  >
                    {t("courses.flow.nextCourse")}
                  </GlassButton>
                ) : (
                  <GlassButton
                    variant="active"
                    size="xl"
                    onClick={handleFinishCourse}
                  >
                    {t("courses.flow.takeQuiz")}
                  </GlassButton>
                )}
                <GlassButton variant="ghost" size="xl" onClick={handleExit}>
                  {t("courses.flow.backToDashboard")}
                </GlassButton>
              </div>
            </div>
          )}

          {!courseComplete && headerText && (
            <header className="app-section-glow mb-8 pb-2">
              {headerText.subtitle && (
                <p className="app-eyebrow mb-1">{headerText.subtitle}</p>
              )}
              <h1 className="app-display text-4xl text-content-primary">
                {headerText.title}
              </h1>
            </header>
          )}

          {!courseComplete &&
            currentItem?.kind === "section" &&
            adminMode &&
            !currentItem.section?.is_published && (
              <div className="mb-6 flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--color-brand-primary-hover)]/30 bg-[color:var(--color-brand-primary-hover)]/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[color:var(--color-brand-primary-hover)]">
                  {t("courses.flow.draftHidden")}
                </span>
              </div>
            )}

          {adminMode && currentItem?.kind === "section" && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <GlassButton
                size="sm"
                variant="ghost"
                onClick={() => handleAddSection(currentItem.lessonId)}
              >
                {t("courses.flow.addSection")}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="ghost"
                onClick={() =>
                  beginEditingSection(currentItem.lessonId, currentItem.section)
                }
              >
                {t("courses.flow.editSection")}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="ghost"
                onClick={() =>
                  handleReorderSection(
                    currentItem.lessonId,
                    currentItem.section.id,
                    "up"
                  )
                }
                disabled={currentSectionIndex <= 0}
              >
                {t("courses.flow.moveUp")}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="ghost"
                onClick={() =>
                  handleReorderSection(
                    currentItem.lessonId,
                    currentItem.section.id,
                    "down"
                  )
                }
                disabled={
                  currentSectionIndex === -1 ||
                  currentSectionIndex >= currentLessonSections.length - 1
                }
              >
                {t("courses.flow.moveDown")}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="danger"
                onClick={() =>
                  handleDeleteSection(
                    currentItem.lessonId,
                    currentItem.section.id
                  )
                }
              >
                {t("shared.delete")}
              </GlassButton>
            </div>
          )}

          {!courseComplete && (
            <div className="flex flex-col gap-3 lg:flex-row lg:gap-8">
              <div className="flex-1 space-y-6 lg:space-y-8">
                {renderSectionBody()}
                {attemptMascotSituation ? (
                  <div className="app-callout">
                    <MascotWithMessage
                      mood="neutral"
                      situation={attemptMascotSituation}
                      fixedMascot={stableLessonMascot}
                      rotateMessages
                      rotationKey={mascotRotationKey}
                      mascotClassName="h-16 w-16 object-contain"
                    />
                  </div>
                ) : null}
              </div>
              {sectionInsight && (
                <aside className="w-full shrink-0 lg:w-64">
                  <div className="relative">
                    <div className="pointer-events-none sticky bottom-6 lg:bottom-6">
                      <MascotWithMessage
                        mood="celebrate"
                        situation="lesson_section_completed"
                        fixedMascot={stableLessonMascot}
                        customMessage={sectionInsight}
                        rotateMessages
                        rotationKey={mascotRotationKey}
                        mascotClassName="h-28 w-28 object-contain"
                      />
                    </div>
                  </div>
                </aside>
              )}
            </div>
          )}

          {!courseComplete && currentItem && (
            <div className="mt-6 hidden flex-wrap items-center justify-between gap-3 sm:mt-10 lg:flex">
              <GlassButton
                variant="active"
                size="lg"
                onClick={() => {
                  if (currentIndex <= 0) {
                    handleGoToPathCourses();
                    return;
                  }
                  setCurrentIndex((prev) => Math.max(0, prev - 1));
                }}
              >
                {currentIndex <= 0
                  ? Number.isFinite(pathIdNumber)
                    ? t("courses.flow.backToCourses")
                    : t("courses.flow.backToDashboard")
                  : t("shared.back")}
              </GlassButton>

              <div className="flex flex-1 justify-center gap-2 px-2">
                <GlassButton
                  variant="ghost"
                  size="lg"
                  onClick={handleGoToAllTopicsPath}
                >
                  {t("courses.flow.backToPath")}
                </GlassButton>
                <GlassButton
                  variant="ghost"
                  size="lg"
                  onClick={handleGoToPathCourses}
                  disabled={!Number.isFinite(pathIdNumber)}
                  aria-disabled={!Number.isFinite(pathIdNumber)}
                >
                  {t("courses.flow.otherCourses")}
                </GlassButton>
              </div>

              {!isBlocked && (
                <GlassButton
                  variant="active"
                  size="lg"
                  disabled={
                    isHeartsMutating ||
                    completeLessonMutation.isPending ||
                    completeSectionMutation.isPending ||
                    checkpointOpen ||
                    checkpointFetching ||
                    aiHelpOpen
                  }
                  onClick={() => {
                    const isExercise =
                      currentItem.kind === "section" &&
                      currentItem.section?.content_type === "exercise";
                    if (isExercise) {
                      const sid = currentItem.section?.id;
                      const sidNum =
                        typeof sid === "number" ? sid : Number(sid);
                      const done =
                        Number.isFinite(sidNum) &&
                        completedSectionIds.includes(sidNum);
                      if (!done) {
                        handleNavigateForward();
                        return;
                      }
                      void maybeCheckpointThenContinue(
                        resolveCheckpointLessonId(
                          flowSections,
                          currentIndex,
                          currentItem
                        )
                      );
                      return;
                    }
                    void handleCompleteCurrent();
                  }}
                >
                  {isLast
                    ? nextCourseIdInPath
                      ? t("courses.flow.nextCourse")
                      : t("shared.finish")
                    : t("shared.continue")}
                </GlassButton>
              )}
            </div>
          )}

          {!courseComplete && isBlocked && (
            <div className="mt-10 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-700">
              {t("courses.flow.outOfHearts")}
            </div>
          )}
        </div>
      </div>

      {/* Mobile: bottom navbar (Back, Paths, Courses, Continue) – same size, sticky to bottom */}
      {!courseComplete && currentItem && (
        <div
          className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-between gap-2 border-t border-[color:var(--color-border-default)] bg-surface-card px-3 py-3 backdrop-blur-sm lg:hidden"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <GlassButton
            variant="active"
            size="lg"
            onClick={() => {
              if (currentIndex <= 0) {
                handleGoToPathCourses();
                return;
              }
              setCurrentIndex((prev) => Math.max(0, prev - 1));
            }}
          >
            {currentIndex <= 0
              ? Number.isFinite(pathIdNumber)
                ? t("courses.flow.backToCourses")
                : t("courses.flow.backToDashboard")
              : t("shared.back")}
          </GlassButton>

          <div className="flex flex-1 justify-center gap-1.5 px-1">
            <GlassButton
              variant="ghost"
              size="lg"
              onClick={handleGoToAllTopicsPath}
            >
              {t("courses.flow.backToPath")}
            </GlassButton>
            <GlassButton
              variant="ghost"
              size="lg"
              onClick={handleGoToPathCourses}
              disabled={!Number.isFinite(pathIdNumber)}
              aria-disabled={!Number.isFinite(pathIdNumber)}
            >
              {t("courses.flow.otherCourses")}
            </GlassButton>
          </div>

          {!isBlocked ? (
            <GlassButton
              variant="active"
              size="lg"
              disabled={
                isHeartsMutating ||
                completeLessonMutation.isPending ||
                completeSectionMutation.isPending ||
                checkpointOpen ||
                checkpointFetching ||
                aiHelpOpen
              }
              onClick={() => {
                const isExercise =
                  currentItem.kind === "section" &&
                  currentItem.section?.content_type === "exercise";
                if (isExercise) {
                  const sid = currentItem.section?.id;
                  const sidNum = typeof sid === "number" ? sid : Number(sid);
                  const done =
                    Number.isFinite(sidNum) &&
                    completedSectionIds.includes(sidNum);
                  if (!done) {
                    handleNavigateForward();
                    return;
                  }
                  void maybeCheckpointThenContinue(
                    resolveCheckpointLessonId(
                      flowSections,
                      currentIndex,
                      currentItem
                    )
                  );
                  return;
                }
                void handleCompleteCurrent();
              }}
            >
              {isLast
                ? nextCourseIdInPath
                  ? t("courses.flow.nextCourse")
                  : t("shared.finish")
                : t("shared.continue")}
            </GlassButton>
          ) : (
            <span className="text-xs font-semibold text-rose-600">
              {t("courses.flow.outOfHearts")}
            </span>
          )}
        </div>
      )}

      {adminMode && (draftSection || editingLessonId) && (
        <div
          className="fixed inset-0 z-[1400] bg-surface-page/92 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t("courses.flow.lessonSectionEditor")}
        >
          <div className="relative h-full w-full">
            <div className="absolute right-4 top-4 z-10 sm:right-6 sm:top-6">
              <GlassButton
                variant="ghost"
                size="sm"
                onClick={() => beginEditingSection(null, null)}
                aria-label={t("courses.flow.closeEditor")}
              >
                ✕
              </GlassButton>
            </div>

            <div className="h-full w-full overflow-hidden p-4 sm:p-6">
              <Suspense
                fallback={
                  <div className="flex min-h-[40vh] items-center justify-center text-sm text-content-muted">
                    {t("courses.flow.loadingEditor")}
                  </div>
                }
              >
                <LessonSectionEditorPanel
                  section={draftSection as LessonSection | null}
                  onChange={
                    updateDraftSection as (
                      updates: Partial<LessonSection>
                    ) => void
                  }
                  onDelete={() => {
                    if (!draftSection || draftSection.lessonId === undefined)
                      return;
                    handleDeleteSection(draftSection.lessonId, draftSection.id);
                  }}
                  onPublishToggle={handlePublishToggle}
                  onSave={handleManualSave}
                  savingState={saveState}
                  exercises={
                    Array.isArray(exercises) ? exercises : exercises?.data || []
                  }
                  loadingExercises={loadingExercises}
                  onExerciseAttach={(exercise) => {
                    if (!exercise) return;
                    updateDraftSection({
                      content_type: "exercise",
                      exercise_type: exercise.type,
                      exercise_data: exercise.exercise_data || {},
                    });
                  }}
                  onCloseRequest={() => beginEditingSection(null, null)}
                  currentSectionTitle={
                    draftSection?.title || currentSection?.title
                  }
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Out of hearts modal */}
      {isOutOfHeartsModalOpen && !courseComplete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t("courses.flow.outOfHeartsModalTitle")}
        >
          <div className="w-full max-w-lg rounded-3xl border border-border bg-surface-card p-6 shadow-2xl shadow-black/25">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-content-primary">
                  {t("courses.flow.outOfHeartsModalTitle")}
                </h3>
                <p className="mt-1 text-sm text-content-muted">
                  {t("courses.flow.outOfHeartsModalSubtitle")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOutOfHeartsModalOpen(false)}
                className="rounded-full border border-[color:var(--color-border-default)] px-3 py-1 text-xs font-semibold text-content-muted hover:border-[color:#2a7347]/40"
                aria-label={t("courses.flow.closeOutOfHearts")}
              >
                ✕
              </button>
            </div>

            <div className="mt-5 rounded-2xl border border-[color:var(--color-border-default)] bg-surface-page px-4 py-3 text-sm text-content-muted">
              {t("courses.flow.nextHeartIn")}{" "}
              <span className="font-semibold text-content-primary">
                {formatCountdown(heartCountdownMs)}
              </span>
            </div>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  setOutOfHeartsModalOpen(false);
                  // Server-verified: correct answers to review-queue
                  // exercises earn the heart back (see hearts_practice.py).
                  // This just routes there and displays progress.
                  navigate("/exercises");
                }}
                disabled={heartsPractice.kind === "capReached"}
                className="inline-flex items-center justify-center rounded-full border border-[color:var(--color-brand-primary)] bg-surface-card px-5 py-2 text-sm font-semibold text-[color:var(--color-brand-primary)] transition hover:bg-[color:var(--color-brand-primary)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("courses.flow.practiseHeart")}
              </button>
              <p
                className={`-mt-1 text-center text-xs ${
                  heartsPractice.kind === "capReached"
                    ? "font-semibold text-content-muted"
                    : "text-content-muted"
                }`}
              >
                {heartsPractice.kind === "capReached"
                  ? t("courses.flow.practiceHeartsCapReached")
                  : t("courses.flow.practiceHeartsProgress", {
                      correctSoFar: heartsPractice.correctSoFar,
                      correctNeeded: heartsPractice.correctNeeded,
                    })}
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    // The free daily cap comes back as 200 + `refill_capped`
                    // (not a 4xx, so older clients don't hang on an unhandled
                    // rejection). Tell the user instead of silently closing.
                    const result = await refillHeartsSafe();
                    if (
                      (result as { refill_capped?: boolean } | null)
                        ?.refill_capped
                    ) {
                      toast.error(t("courses.flow.refillCapReached"));
                      return;
                    }
                    toast.success(t("courses.flow.heartsRefilled"));
                  } catch {
                    toast.error(t("courses.flow.refillFailed"));
                  } finally {
                    setOutOfHeartsModalOpen(false);
                  }
                }}
                disabled={isHeartsMutating}
                className="inline-flex items-center justify-center rounded-full bg-[color:#2a7347] px-5 py-2 text-sm font-semibold text-[color:var(--color-brand-primary)] shadow-lg shadow-[color:#2a7347]/25"
              >
                {t("courses.flow.refillHearts")}
              </button>
              <button
                type="button"
                onClick={handleExit}
                className="inline-flex items-center justify-center rounded-full border border-[color:var(--color-border-default)] px-5 py-2 text-sm font-semibold text-content-muted hover:border-[color:#2a7347]/40 hover:text-[color:#2a7347]"
              >
                {t("courses.flow.backToDashboard")}
              </button>
            </div>
          </div>
        </div>
      )}

      <LessonCheckpointQuizModal
        open={checkpointOpen}
        quizzes={checkpointQuizzes}
        courseId={courseIdNumber}
        onFinished={() => {
          setCheckpointOpen(false);
          setCheckpointQuizzes([]);
          handleNavigateForward();
        }}
      />

      <LessonAIHelpModal
        open={aiHelpOpen}
        context={aiHelpContext}
        onDismiss={handleAiHelpDismiss}
      />
    </div>
  );
}

export default CourseFlowPage;
