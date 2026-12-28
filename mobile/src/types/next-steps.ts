export type StepCategory = "learn" | "action" | "review" | "explore";

export type NextStep = {
  id: string;
  title: string;
  description: string;
  category: StepCategory;
  xp: number;
  /** In-app route where the step is actually done (e.g. /tools/budget-planner). */
  route?: string;
};

export type NextStepsResponse = {
  steps: NextStep[];
  completed_today: number;
  limit: number;
};

export const CATEGORY_LABEL_KEYS: Record<StepCategory, string> = {
  learn: "mobileTools.nextSteps.categories.learn",
  action: "mobileTools.nextSteps.categories.action",
  review: "mobileTools.nextSteps.categories.review",
  explore: "mobileTools.nextSteps.categories.explore",
};

export const CATEGORY_COLORS: Record<StepCategory, string> = {
  learn: "#3b82f6",
  action: "#2a7347",
  review: "#f59e0b",
  explore: "#8b5cf6",
};

/** Fallback steps when API is unavailable */
export const DEMO_STEPS: (Omit<NextStep, "title" | "description"> & {
  titleKey: string;
  descriptionKey: string;
})[] = [
  {
    id: "demo-1",
    titleKey: "mobileTools.nextSteps.demo.savingsRateTitle",
    descriptionKey: "mobileTools.nextSteps.demo.savingsRateBody",
    category: "action",
    xp: 10,
  },
  {
    id: "demo-2",
    titleKey: "mobileTools.nextSteps.demo.inflationTitle",
    descriptionKey: "mobileTools.nextSteps.demo.inflationBody",
    category: "learn",
    xp: 5,
  },
  {
    id: "demo-3",
    titleKey: "mobileTools.nextSteps.demo.indicesTitle",
    descriptionKey: "mobileTools.nextSteps.demo.indicesBody",
    category: "explore",
    xp: 5,
  },
];
