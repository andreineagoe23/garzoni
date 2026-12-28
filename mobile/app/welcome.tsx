import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewToken,
} from "react-native";
import { Image as ExpoImage } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Svg, {
  Path,
  Circle,
  Ellipse,
  Rect,
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
} from "react-native-svg";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Trans, useTranslation } from "react-i18next";
import {
  authLogoWhiteRectangularUrl,
  garzoniDemoVideoUrl,
} from "@garzoni/core";
import { brand } from "../src/theme/brand";
import { darkPalette } from "../src/theme/palettes";
import { setWelcomeSeen } from "../src/auth/firstRunFlags";
import { savePendingReferralCode } from "../src/auth/pendingReferral";
import {
  useResponsive,
  FOCUSED_CONTENT_MAX_WIDTH,
} from "../src/utils/platform";
import { AppPressable } from "../src/components/ui";

const C = {
  bg: brand.bgDark,
  bgDeep: brand.bgDeep,
  surface: brand.bgCard,
  surfaceRaised: darkPalette.surfaceElevated,
  primary: brand.green,
  primaryBright: brand.greenBright,
  primaryText: brand.greenText,
  primarySoft: brand.greenSoft,
  gold: brand.gold,
  goldWarm: brand.goldWarm,
  border: brand.borderGlass,
  borderSoft: darkPalette.borderSoft,
  text: brand.text,
  muted: brand.textMuted,
  faint: darkPalette.textFaint,
  ghost: "rgba(229,231,235,0.12)",
};

// ─── Slide copy ─────────────────────────────────────────────────────────────
type SlideCopy = {
  id: "streak" | "tools" | "plans";
  eyebrowKey: string;
  headlineKey: string;
  subKey: string;
  ctaKey: string;
};

const EM = (
  <Text style={{ fontStyle: "italic", color: C.goldWarm, fontWeight: "400" }} />
);

const SLIDES: SlideCopy[] = [
  {
    id: "streak",
    eyebrowKey: "mobileWelcome.streak.eyebrow",
    headlineKey: "mobileWelcome.streak.headline",
    subKey: "mobileWelcome.streak.sub",
    ctaKey: "demoLesson.continue",
  },
  {
    id: "tools",
    eyebrowKey: "mobileWelcome.tools.eyebrow",
    headlineKey: "mobileWelcome.tools.headline",
    subKey: "mobileWelcome.tools.sub",
    ctaKey: "demoLesson.continue",
  },
  {
    id: "plans",
    eyebrowKey: "mobileWelcome.plans.eyebrow",
    headlineKey: "mobileWelcome.plans.headline",
    subKey: "mobileWelcome.plans.sub",
    ctaKey: "onboarding.introButtonStart",
  },
];

// ─── Radial glow helper (SVG, so fade actually fades) ──────────────────────
type GlowProps = {
  width: number;
  height: number;
  color: string;
  opacity?: number;
  stopFar?: number; // 0-1, where transparent stop lands
  shape?: "circle" | "ellipse";
  style?: object;
};
function Glow({
  width,
  height,
  color,
  opacity = 1,
  stopFar = 0.7,
  shape = "circle",
  style,
}: GlowProps) {
  const id = `g-${Math.round(width)}-${Math.round(height)}-${color.length}`;
  return (
    <Svg
      width={width}
      height={height}
      style={style as never}
      pointerEvents="none"
    >
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0%" stopColor={color} stopOpacity={opacity} />
          <Stop
            offset={`${stopFar * 100}%`}
            stopColor={color}
            stopOpacity={0}
          />
        </RadialGradient>
      </Defs>
      {shape === "circle" ? (
        <Circle
          cx={width / 2}
          cy={height / 2}
          r={Math.min(width, height) / 2}
          fill={`url(#${id})`}
        />
      ) : (
        <Ellipse
          cx={width / 2}
          cy={height / 2}
          rx={width / 2}
          ry={height / 2}
          fill={`url(#${id})`}
        />
      )}
    </Svg>
  );
}

// ─── Slide 1: streak card stack ─────────────────────────────────────────────
function SlideStreak() {
  const { t } = useTranslation("common");
  const days = t("mobileWelcome.mock.days", {
    returnObjects: true,
  }) as unknown as string[];
  const streakIdx = 2;
  return (
    <View style={s.streakWrap}>
      <View style={s.glowAbs} pointerEvents="none">
        <Glow
          width={340}
          height={340}
          color={C.primary}
          opacity={0.28}
          stopFar={0.6}
        />
      </View>
      <View style={s.backLessonCard}>
        <View style={s.lessonBadge}>
          <Text style={s.lessonBadgeText}>02</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.eyebrowMini}>
            {t("mobileWelcome.mock.lessonMeta")}
          </Text>
          <Text style={s.lessonTitle}>
            {t("mobileWelcome.mock.lessonTitle")}
          </Text>
        </View>
      </View>
      <View style={s.heroCard}>
        <View style={s.heroRowTop}>
          <View style={s.inlineRow}>
            <View style={s.goldDot} />
            <Text style={s.heroLabel}>
              {t("mobileWelcome.mock.currentStreak")}
            </Text>
          </View>
          <Text style={s.dayCount}>{t("mobileWelcome.mock.dayCount")}</Text>
        </View>
        <View style={s.xpRow}>
          <Text style={s.xpValue}>120</Text>
          <Text style={s.xpUnit}>XP</Text>
        </View>
        <View style={s.streakStrip}>
          {days.map((d, i) => {
            const done = i < streakIdx;
            const today = i === streakIdx;
            const future = i > streakIdx;
            return (
              <View key={`${d}-${i}`} style={s.streakCell}>
                <View
                  style={[
                    s.streakPip,
                    {
                      backgroundColor: today
                        ? C.primary
                        : done
                          ? C.primarySoft
                          : "transparent",
                      borderColor: today
                        ? C.primaryBright
                        : done
                          ? "rgba(42,115,71,0.4)"
                          : C.borderSoft,
                    },
                  ]}
                >
                  {done ? (
                    <Svg width={12} height={12} viewBox="0 0 12 12">
                      <Path
                        d="M2 6l3 3 5-6"
                        stroke={C.primaryBright}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                      />
                    </Svg>
                  ) : today ? (
                    <View style={s.goldPip} />
                  ) : null}
                </View>
                <Text
                  style={[
                    s.streakDayLabel,
                    {
                      color: today ? C.text : future ? C.faint : C.muted,
                      fontWeight: today ? "600" : "400",
                    },
                  ]}
                >
                  {d}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

// ─── Slide 2: layered tool cards ────────────────────────────────────────────
function SlideTools() {
  const { t } = useTranslation("common");
  return (
    <View style={s.toolsWrap}>
      <View style={s.glowAbsCenter} pointerEvents="none">
        <Glow
          width={320}
          height={320}
          color={C.primary}
          opacity={0.3}
          stopFar={0.65}
        />
      </View>
      <View style={s.toolBackLeft}>
        <Text style={s.eyebrowMini}>{t("mobileWelcome.mock.simulator")}</Text>
        <Text style={s.toolSubTitle}>{t("mobileWelcome.mock.debtPayoff")}</Text>
        <View style={s.barsRow}>
          {[14, 22, 18, 26, 20, 14, 8, 4].map((h, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: h,
                marginHorizontal: 1,
                backgroundColor: i < 4 ? C.primary : C.primarySoft,
                borderRadius: 2,
              }}
            />
          ))}
        </View>
      </View>
      <View style={s.toolBackRight}>
        <Text style={s.eyebrowMini}>{t("mobileWelcome.mock.projection")}</Text>
        <Text style={s.toolSubTitle}>{t("mobileWelcome.mock.savings")}</Text>
        <Svg width={88} height={24} viewBox="0 0 88 24">
          <Path
            d="M0 18 Q12 16 20 12 T40 8 T60 6 T88 2"
            stroke={C.primaryBright}
            strokeWidth={1.5}
            fill="none"
            strokeLinecap="round"
          />
          <Path
            d="M0 18 Q12 16 20 12 T40 8 T60 6 T88 2 L88 24 L0 24 Z"
            fill={C.primaryBright}
            opacity={0.12}
          />
        </Svg>
      </View>
      <View style={s.toolFront}>
        <View style={s.heroRowTop}>
          <Text style={s.eyebrowMini}>
            {t("mobileWelcome.mock.calculator")}
          </Text>
          <View style={s.aiChip}>
            <Svg width={10} height={10} viewBox="0 0 10 10">
              <Path
                d="M5 0l1.2 3.3L10 5l-3.8 1.7L5 10l-1.2-3.3L0 5l3.8-1.7z"
                fill={C.primaryBright}
              />
            </Svg>
            <Text style={s.aiChipText}>AI</Text>
          </View>
        </View>
        <Text style={s.italicMuted}>
          {t("mobileWelcome.mock.monthlyBudget")}
        </Text>
        <Text style={s.bigNumber}>{t("mobileWelcome.mock.budgetAmount")}</Text>
        <View style={s.segRow}>
          <View
            style={{ flex: 42, backgroundColor: C.primaryBright, height: 6 }}
          />
          <View
            style={{
              flex: 28,
              backgroundColor: C.goldWarm,
              opacity: 0.7,
              height: 6,
              marginHorizontal: 2,
            }}
          />
          <View style={{ flex: 30, backgroundColor: C.ghost, height: 6 }} />
        </View>
        <View style={s.segLabels}>
          <Text style={s.segLabel}>{t("mobileWelcome.mock.needs")}</Text>
          <Text style={s.segLabel}>{t("mobileWelcome.mock.wants")}</Text>
          <Text style={s.segLabel}>{t("mobileWelcome.mock.save")}</Text>
        </View>
      </View>
    </View>
  );
}

// ─── Slide 3: plan tiers (clickable) ────────────────────────────────────────
type TierId = "starter" | "plus" | "pro";
const TIERS: {
  id: TierId;
  name: string;
  tagKey: string;
  gold: boolean;
  perkKeys: string[];
}[] = [
  {
    id: "starter",
    name: "Starter",
    tagKey: "mobileWelcome.tiers.starter.tag",
    gold: false,
    perkKeys: [
      "mobileWelcome.tiers.starter.perk1",
      "mobileWelcome.tiers.starter.perk2",
      "mobileWelcome.tiers.starter.perk3",
    ],
  },
  {
    id: "plus",
    name: "Plus",
    tagKey: "mobileWelcome.tiers.plus.tag",
    gold: false,
    perkKeys: [
      "mobileWelcome.tiers.plus.perk1",
      "mobileWelcome.tiers.plus.perk2",
      "mobileWelcome.tiers.plus.perk3",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tagKey: "mobileWelcome.tiers.pro.tag",
    gold: true,
    perkKeys: [
      "mobileWelcome.tiers.pro.perk1",
      "mobileWelcome.tiers.pro.perk2",
      "mobileWelcome.tiers.pro.perk3",
    ],
  },
];

function SlidePlans() {
  const { t } = useTranslation("common");
  const [selected, setSelected] = useState<TierId>("pro");
  const active = TIERS.find((t) => t.id === selected) ?? TIERS[2];
  return (
    <View style={s.plansOuter}>
      <View style={s.goldGlowAbs} pointerEvents="none">
        <Glow
          width={340}
          height={240}
          color={C.goldWarm}
          opacity={0.22}
          stopFar={0.7}
          shape="ellipse"
        />
      </View>
      <View style={s.tiersCol}>
        {TIERS.map((tier) => {
          const isSel = tier.id === selected;
          const isPro = tier.gold;
          return (
            <Pressable
              key={tier.id}
              onPress={() => setSelected(tier.id)}
              accessibilityRole="button"
              accessibilityLabel={t("mobileWelcome.tiers.planLabel", {
                name: tier.name,
              })}
              style={[
                s.tierRow,
                {
                  backgroundColor: isPro ? "rgba(230,200,122,0.08)" : C.surface,
                  borderColor: isSel
                    ? isPro
                      ? C.goldWarm
                      : C.primaryBright
                    : isPro
                      ? C.goldWarm
                      : C.border,
                  transform: [{ scale: isSel ? 1.03 : 1 }],
                },
              ]}
            >
              <View style={s.tierLeft}>
                <View
                  style={[
                    s.tierDot,
                    {
                      backgroundColor: isPro ? C.gold : C.ghost,
                    },
                  ]}
                />
                <View>
                  <Text
                    style={[s.tierName, { color: isPro ? C.goldWarm : C.text }]}
                  >
                    {tier.name}
                  </Text>
                  {isPro ? (
                    <Text style={s.tierRecommended}>
                      {t("mobileWelcome.tiers.recommended")}
                    </Text>
                  ) : null}
                </View>
              </View>
              <Text
                style={[
                  s.tierTag,
                  isPro && { fontStyle: "italic", color: C.goldWarm },
                ]}
              >
                {t(tier.tagKey)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={s.perksCol}>
        {active.perkKeys.map((perk) => (
          <View key={perk} style={s.perkRow}>
            <Svg width={14} height={14} viewBox="0 0 14 14">
              <Circle cx={7} cy={7} r={7} fill={C.primarySoft} />
              <Path
                d="M4 7.2l2 2 4-4.5"
                stroke={C.primaryBright}
                strokeWidth={1.6}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
            <Text style={s.perkText}>{t(perk)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Horizontal inset aligned with footer CTA so header + Skip match button margins. */
const HEADER_PAD_H = 20;

/** Target header height; width follows intrinsic aspect so `contain` doesn’t letterbox/center inside the box. */
const WORDMARK_HEIGHT = 36;
/** Until `Image.getSize` returns (remote bitmap). */
const WORDMARK_ASPECT_FALLBACK = 4.75;

/** PNG wordmark (CDN uses e_trim); text fallback if offline or load error. */
function WelcomeWordmark() {
  const uri = authLogoWhiteRectangularUrl({ width: 560 });
  const { width: screenW } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!uri) return;
    Image.getSize(
      uri,
      (w, h) => {
        if (w > 0 && h > 0) setNatural({ w, h });
      },
      () => setFailed(true),
    );
  }, [uri]);

  if (!uri || failed) {
    return (
      <Text style={welcomeStyles.logoFallback} accessibilityRole="header">
        garzoni
      </Text>
    );
  }

  const aspect =
    natural && natural.h > 0 ? natural.w / natural.h : WORDMARK_ASPECT_FALLBACK;
  const maxW = Math.max(140, screenW - HEADER_PAD_H * 2 - 76);
  let imgW = aspect * WORDMARK_HEIGHT;
  let imgH = WORDMARK_HEIGHT;
  if (imgW > maxW) {
    imgW = maxW;
    imgH = maxW / aspect;
  }

  return (
    <ExpoImage
      accessibilityLabel="Garzoni"
      accessibilityRole="header"
      source={{ uri }}
      style={{
        width: imgW,
        height: imgH,
        alignSelf: "flex-start",
      }}
      contentFit="contain"
      onError={() => setFailed(true)}
    />
  );
}

const welcomeStyles = StyleSheet.create({
  logoFallback: {
    flexShrink: 0,
    fontSize: 28,
    fontWeight: "600",
    color: C.text,
    letterSpacing: -0.45,
    includeFontPadding: false,
  },
});

// ─── Screen ─────────────────────────────────────────────────────────────────
export default function WelcomeScreen() {
  const { t } = useTranslation("common");
  const { width, height } = useWindowDimensions();
  const { isTablet, gutter } = useResponsive();
  // Baseline layout was tuned for a ~812dp-tall iPhone. Android ships varying
  // default Display Size / density, so the same DP art overflows short/zoomed
  // screens. Shrink the hero art (and headline) to fit available height; caps
  // at 1 so tall screens stay byte-identical to the original design.
  // 485 = header, copy, dots and both buttons of the tallest slide (the first).
  const insets = useSafeAreaInsets();
  const heroScale = Math.min(
    1,
    Math.max(0.5, (height - insets.top - insets.bottom - 485) / 320),
  );
  const compact = height < 760;
  const heroSlotHeight = Math.round(320 * heroScale);
  const horizontalPad = HEADER_PAD_H + (isTablet ? gutter : 0);
  // On tablet, center the interactive column so the CTA/copy don't stretch
  // edge-to-edge. On phone this is undefined → full-width (unchanged).
  const colCap = isTablet
    ? ({ maxWidth: FOCUSED_CONTENT_MAX_WIDTH, alignSelf: "center" } as const)
    : null;
  const listRef = useRef<FlatList<SlideCopy>>(null);
  const [idx, setIdx] = useState(0);
  const [demoOpen, setDemoOpen] = useState(false);
  const { ref: refParam } = useLocalSearchParams<{ ref?: string }>();

  // Created on mount so the clip preloads/buffers before the user taps "Watch demo".
  const demoPlayer = useVideoPlayer(garzoniDemoVideoUrl(), (player) => {
    player.loop = false;
  });

  const openDemo = () => {
    setDemoOpen(true);
    demoPlayer.currentTime = 0;
    demoPlayer.play();
  };
  const closeDemo = () => {
    demoPlayer.pause();
    setDemoOpen(false);
  };

  useEffect(() => {
    if (refParam) void savePendingReferralCode(refParam);
  }, [refParam]);

  const viewabilityConfig = useMemo(
    () => ({ viewAreaCoveragePercentThreshold: 70 }),
    [],
  );
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const n = viewableItems[0]?.index;
      if (typeof n === "number") setIdx(n);
    },
  ).current;

  const last = idx === SLIDES.length - 1;
  const slide = SLIDES[idx];

  const markSeenAndGo = async (href: "/login" | "/register") => {
    await setWelcomeSeen();
    router.replace(href);
  };

  const onContinue = () => {
    if (last) {
      void markSeenAndGo("/register");
      return;
    }
    listRef.current?.scrollToIndex({ index: idx + 1, animated: true });
  };

  const renderHero = (id: SlideCopy["id"]) => {
    if (id === "streak") return <SlideStreak />;
    if (id === "tools") return <SlideTools />;
    return <SlidePlans />;
  };

  return (
    <SafeAreaView style={s.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.ambientTop} pointerEvents="none">
        <Glow
          width={460}
          height={320}
          color={C.primary}
          opacity={0.18}
          stopFar={0.55}
          shape="ellipse"
        />
      </View>
      <View style={s.ambientBottom} pointerEvents="none">
        <Glow
          width={360}
          height={260}
          color={C.goldWarm}
          opacity={0.06}
          stopFar={0.5}
          shape="ellipse"
        />
      </View>

      <View
        style={[
          s.topBar,
          { width: "100%", paddingHorizontal: horizontalPad },
          colCap,
        ]}
      >
        <WelcomeWordmark />
        <View style={s.topBarActions}>
          <Pressable
            onPress={openDemo}
            style={s.watchDemoBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("mobileWelcome.watchDemoLabel")}
          >
            <Svg width={11} height={11} viewBox="0 0 16 16">
              <Path
                d="M4.5 3.2a.7.7 0 0 1 1.06-.6l7 4.8a.7.7 0 0 1 0 1.2l-7 4.8a.7.7 0 0 1-1.06-.6V3.2z"
                fill={C.primaryBright}
              />
            </Svg>
            <Text style={s.watchDemoLabel}>{t("mobileWelcome.watchDemo")}</Text>
          </Pressable>
          <Pressable
            onPress={() => void markSeenAndGo("/login")}
            style={s.skipBtn}
            hitSlop={10}
          >
            <Text style={s.skip}>{t("onboarding.introSkip")}</Text>
          </Pressable>
        </View>
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        renderItem={({ item }) => (
          <View style={[s.slide, { width }]}>
            <View
              style={[
                s.contentCol,
                { width: "100%", paddingHorizontal: horizontalPad },
                colCap,
              ]}
            >
              <View
                style={[
                  s.heroSlot,
                  // Only bound/clip when actually scaling down. On tall screens
                  // (heroScale === 1) keep the original min-height box so iOS is
                  // byte-identical.
                  heroScale < 1 && {
                    height: heroSlotHeight,
                    minHeight: 0,
                    overflow: "hidden",
                  },
                ]}
              >
                <View
                  style={
                    heroScale < 1
                      ? { transform: [{ scale: heroScale }] }
                      : undefined
                  }
                >
                  {renderHero(item.id)}
                </View>
              </View>
              <View style={s.copyBlock}>
                <Text style={s.eyebrow}>
                  {t(item.eyebrowKey).toUpperCase()}
                </Text>
                <Text
                  style={[
                    s.headline,
                    compact && { fontSize: 28, lineHeight: 32 },
                  ]}
                >
                  <Trans
                    t={t}
                    i18nKey={item.headlineKey}
                    components={{ em: EM }}
                  />
                </Text>
                <Text style={s.sub}>{t(item.subKey)}</Text>
              </View>
            </View>
          </View>
        )}
      />

      <View style={s.dots}>
        {SLIDES.map((_, i) => {
          const a = i === idx;
          return (
            <View
              key={i}
              style={[
                s.dot,
                {
                  width: a ? 22 : 6,
                  backgroundColor: a ? C.primaryBright : C.ghost,
                },
                a && s.dotActiveGlow,
              ]}
            />
          );
        })}
      </View>

      <View
        style={[
          s.footer,
          { width: "100%", paddingHorizontal: horizontalPad },
          colCap,
        ]}
      >
        <AppPressable
          onPress={onContinue}
          haptic="light"
          rippleColor="rgba(255,255,255,0.25)"
          style={s.cta}
          accessibilityRole="button"
        >
          <Svg style={StyleSheet.absoluteFill as never} pointerEvents="none">
            <Defs>
              <LinearGradient id="ctaGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={C.primaryBright} stopOpacity={1} />
                <Stop offset="100%" stopColor={C.primary} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width="100%" height="100%" fill="url(#ctaGrad)" />
          </Svg>
          <View style={s.ctaHighlight} pointerEvents="none" />
          <Text style={s.ctaLabel}>{t(slide.ctaKey)}</Text>
        </AppPressable>
        {/* Reciprocity before signup (3.1): a free bundled demo lesson, offered
            prominently on the first slide. router.push keeps the carousel on the
            back stack so "close" returns here. */}
        {idx === 0 ? (
          <AppPressable
            onPress={() => router.push("/demo-lesson")}
            haptic="light"
            style={s.tryLessonBtn}
            accessibilityRole="button"
          >
            <Text style={s.tryLessonLabel}>{t("demoLesson.entryCta")}</Text>
          </AppPressable>
        ) : null}
        <Pressable onPress={() => void markSeenAndGo("/login")} hitSlop={10}>
          <Text style={s.loginLink}>
            {t("auth.register.hasAccount")}{" "}
            <Text style={{ color: C.primaryText, fontWeight: "600" }}>
              {t("demoLesson.done.login")}
            </Text>
          </Text>
        </Pressable>
      </View>

      <Modal
        visible={demoOpen}
        animationType="fade"
        onRequestClose={closeDemo}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <View style={s.demoBackdrop}>
          <VideoView
            player={demoPlayer}
            style={s.demoVideo}
            contentFit="contain"
            nativeControls
            allowsFullscreen
          />
          <Pressable
            onPress={closeDemo}
            style={s.demoClose}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t("mobileWelcome.closeDemo")}
          >
            <Text style={s.demoCloseLabel}>✕</Text>
          </Pressable>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  ambientTop: {
    position: "absolute",
    top: -60,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  ambientBottom: {
    position: "absolute",
    bottom: -40,
    right: -60,
  },
  topBar: {
    paddingHorizontal: HEADER_PAD_H,
    paddingTop: 10,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 52,
  },
  skip: {
    fontSize: 15,
    fontWeight: "600",
    color: C.faint,
    letterSpacing: 0.2,
    lineHeight: 22,
  },
  skipBtn: {
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  topBarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  watchDemoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.ghost,
  },
  watchDemoLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: C.text,
    letterSpacing: 0.2,
  },
  demoBackdrop: {
    flex: 1,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
  },
  demoVideo: {
    width: "100%",
    height: "100%",
  },
  demoClose: {
    position: "absolute",
    top: 52,
    right: 20,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  demoCloseLabel: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "600",
    lineHeight: 20,
  },

  slide: { paddingTop: 8, alignItems: "center" },
  contentCol: { alignItems: "center" },
  heroSlot: {
    width: "100%",
    minHeight: 320,
    paddingHorizontal: 20,
    justifyContent: "center",
    alignItems: "center",
  },

  copyBlock: { paddingHorizontal: 28, paddingTop: 10, width: "100%" },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 2,
    color: C.faint,
    fontWeight: "500",
    marginBottom: 12,
  },
  headline: {
    // iOS clips glyphs at the text box; the italic "p" overhangs its left edge.
    paddingHorizontal: 4,
    marginHorizontal: -4,
    fontSize: 34,
    lineHeight: 38,
    color: C.text,
    fontWeight: "500",
    letterSpacing: -0.8,
  },
  sub: {
    fontSize: 15,
    lineHeight: 22,
    color: C.muted,
    marginTop: 12,
    maxWidth: 340,
  },

  dots: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 7,
    marginTop: 20,
  },
  dot: { height: 6, borderRadius: 3 },
  dotActiveGlow: {
    shadowColor: C.primaryBright,
    shadowOpacity: 0.6,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },

  footer: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 36,
    gap: 14,
  },
  cta: {
    height: 56,
    borderRadius: 28,
    backgroundColor: C.primary,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 14 },
    elevation: 8,
  },
  ctaHighlight: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  ctaLabel: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  tryLessonBtn: {
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: C.primaryBright,
    backgroundColor: C.ghost,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  tryLessonLabel: {
    color: C.text,
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  loginLink: { textAlign: "center", fontSize: 13, color: C.muted },

  // streak
  streakWrap: {
    width: "100%",
    alignItems: "center",
    paddingTop: 24,
  },
  glowAbs: {
    position: "absolute",
    top: -20,
    alignSelf: "center",
  },
  backLessonCard: {
    width: 268,
    height: 88,
    borderRadius: 20,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.borderSoft,
    marginBottom: -64,
    transform: [{ translateY: 8 }, { rotate: "-3deg" }],
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    opacity: 0.85,
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 20 },
    elevation: 6,
  },
  lessonBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: C.primarySoft,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },
  lessonBadgeText: {
    fontSize: 18,
    fontStyle: "italic",
    fontWeight: "600",
    color: C.primaryText,
  },
  eyebrowMini: {
    fontSize: 10,
    color: C.faint,
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  lessonTitle: { fontSize: 14, color: C.text, fontWeight: "500" },
  heroCard: {
    width: 296,
    borderRadius: 26,
    backgroundColor: C.surfaceRaised,
    borderWidth: 1,
    borderColor: C.border,
    padding: 22,
    shadowColor: "#000",
    shadowOpacity: 0.6,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 30 },
    elevation: 10,
  },
  heroRowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 18,
  },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  goldDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.gold,
  },
  heroLabel: {
    fontSize: 11,
    letterSpacing: 0.8,
    color: C.muted,
    fontWeight: "500",
  },
  dayCount: {
    fontSize: 14,
    fontStyle: "italic",
    color: C.goldWarm,
    fontWeight: "500",
  },
  xpRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    marginBottom: 22,
  },
  xpValue: {
    fontSize: 64,
    lineHeight: 64,
    color: C.text,
    fontWeight: "300",
    letterSpacing: -2,
  },
  xpUnit: {
    fontSize: 12,
    letterSpacing: 1,
    color: C.muted,
    marginBottom: 10,
  },
  streakStrip: { flexDirection: "row", gap: 6 },
  streakCell: { flex: 1, alignItems: "center", gap: 6 },
  streakPip: {
    width: "100%",
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  goldPip: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.gold,
  },
  streakDayLabel: { fontSize: 10, letterSpacing: 0.4 },

  // tools
  toolsWrap: {
    width: "100%",
    height: 300,
    justifyContent: "center",
    alignItems: "center",
  },
  glowAbsCenter: {
    position: "absolute",
    alignSelf: "center",
  },
  toolBackLeft: {
    position: "absolute",
    width: 164,
    height: 108,
    left: "14%",
    top: "22%",
    borderRadius: 18,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    transform: [{ rotate: "-8deg" }],
    opacity: 0.82,
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 16 },
    elevation: 4,
  },
  toolBackRight: {
    position: "absolute",
    width: 164,
    height: 108,
    right: "14%",
    top: "22%",
    borderRadius: 18,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    transform: [{ rotate: "7deg" }],
    opacity: 0.82,
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 16 },
    elevation: 4,
  },
  toolFront: {
    width: 248,
    borderRadius: 20,
    backgroundColor: C.surfaceRaised,
    borderWidth: 1,
    borderColor: C.border,
    padding: 18,
    shadowColor: "#000",
    shadowOpacity: 0.65,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 26 },
    elevation: 12,
  },
  toolSubTitle: {
    fontSize: 13,
    color: C.text,
    fontWeight: "500",
    marginBottom: 8,
  },
  barsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    height: 32,
  },
  aiChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 100,
    backgroundColor: C.primarySoft,
    borderWidth: 1,
    borderColor: "rgba(42,115,71,0.35)",
  },
  aiChipText: {
    fontSize: 10,
    color: C.primaryText,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  italicMuted: {
    fontStyle: "italic",
    color: C.muted,
    fontSize: 14,
    marginBottom: 4,
  },
  bigNumber: {
    fontSize: 40,
    color: C.text,
    fontWeight: "400",
    letterSpacing: -1,
    marginBottom: 14,
  },
  segRow: {
    flexDirection: "row",
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 8,
  },
  segLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  segLabel: { fontSize: 10, color: C.muted },

  // plans
  plansOuter: { width: "100%", alignItems: "center", paddingTop: 8 },
  goldGlowAbs: {
    position: "absolute",
    bottom: -30,
    alignSelf: "center",
  },
  tiersCol: { width: 300, gap: 10 },
  tierRow: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tierLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  tierDot: { width: 10, height: 10, borderRadius: 5 },
  tierName: { fontSize: 16, fontWeight: "600", letterSpacing: -0.2 },
  tierRecommended: {
    fontSize: 10,
    letterSpacing: 1,
    color: C.goldWarm,
    marginTop: 2,
    opacity: 0.75,
  },
  tierTag: { fontSize: 12, color: C.muted },

  perksCol: {
    width: 300,
    marginTop: 10,
    gap: 7,
    paddingLeft: 4,
  },
  perkRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  perkText: { fontSize: 13, color: C.muted },
});

// Silence unused svg imports when building static extraction bundles
void Ellipse;
void Rect;
