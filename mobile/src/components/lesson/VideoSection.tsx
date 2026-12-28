import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import YoutubePlayer from "react-native-youtube-iframe";
import { spacing, typography } from "../../theme/tokens";
import { useThemeColors } from "../../theme/ThemeContext";
import type { ThemeColors } from "../../theme/palettes";

function youtubeIdFromUrl(url: string): string | null {
  const m = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/,
  );
  return m?.[1] ?? null;
}

type Props = {
  url?: string;
  title?: string;
};

function createVideoStyles(c: ThemeColors) {
  return StyleSheet.create({
    wrap: { marginBottom: spacing.md },
    title: {
      fontSize: typography.md,
      fontWeight: "600",
      color: c.text,
      marginBottom: spacing.sm,
    },
    box: {
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: c.black,
      alignSelf: "center",
    },
    muted: { color: c.textMuted, fontSize: typography.sm },
    err: { color: c.error, marginTop: spacing.sm, fontSize: typography.sm },
  });
}

function InlineVideoPlayer({
  uri,
  width,
  height,
  onPlaybackError,
}: {
  uri: string;
  width: number;
  height: number;
  onPlaybackError: () => void;
}) {
  const player = useVideoPlayer(uri);

  useEffect(() => {
    const sub = player.addListener("statusChange", ({ status }) => {
      if (status === "error") onPlaybackError();
    });
    return () => sub.remove();
  }, [player, onPlaybackError]);

  return (
    <VideoView
      player={player}
      style={{ width, height }}
      nativeControls
      contentFit="contain"
    />
  );
}

export default function VideoSection({ url, title }: Props) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const styles = useMemo(() => createVideoStyles(c), [c]);
  const { width } = useWindowDimensions();
  const w = width - spacing.xl * 2;
  const h = Math.round((w * 9) / 16);
  const [err, setErr] = useState<string | null>(null);

  const yid = useMemo(() => (url ? youtubeIdFromUrl(url) : null), [url]);
  const trimmed = url?.trim() ?? "";

  useEffect(() => {
    setErr(null);
  }, [trimmed]);

  const onPlaybackError = useMemo(
    () => () => setErr(t("courses.flow.videoFailed")),
    [t],
  );

  if (!trimmed) {
    return <Text style={styles.muted}>{t("courses.flow.noVideoUrl")}</Text>;
  }

  return (
    <View style={styles.wrap}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {yid ? (
        <View style={[styles.box, { width: w, height: h }]}>
          <YoutubePlayer height={h} width={w} videoId={yid} />
        </View>
      ) : (
        <View style={[styles.box, { width: w, height: h }]}>
          <InlineVideoPlayer
            uri={trimmed}
            width={w}
            height={h}
            onPlaybackError={onPlaybackError}
          />
        </View>
      )}
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}
