import React, { useCallback, useEffect, useRef } from "react";
import {
  Animated,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";
import KeyboardAwareScrollView from "../../../components/ui/KeyboardAwareScrollView";
import { useThemeColors } from "../../../theme/ThemeContext";
import { spacing, typography, radius } from "../../../theme/tokens";
import type { RealityCheckForm } from "../../../types/reality-check";
import { currencySymbol, normalizeDecimalInput } from "@garzoni/core";

const CUR = currencySymbol();

const SCREEN_HEIGHT = Dimensions.get("window").height;
const SNAP = SCREEN_HEIGHT * 0.88;

type Props = {
  visible: boolean;
  form: RealityCheckForm;
  onChange: (field: keyof RealityCheckForm, value: string) => void;
  onClose: () => void;
  onCalculate: () => void;
};

export function InputSheet({
  visible,
  form,
  onChange,
  onClose,
  onCalculate,
}: Props) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: visible ? SCREEN_HEIGHT - SNAP : SCREEN_HEIGHT,
      useNativeDriver: true,
      bounciness: 3,
    }).start();
  }, [visible, translateY]);

  const field = useCallback(
    (
      label: string,
      key: keyof RealityCheckForm,
      placeholder: string,
      hint?: string,
    ) => (
      <View style={fieldStyles.wrapper}>
        <Text style={[fieldStyles.label, { color: c.textMuted }]}>{label}</Text>
        <TextInput
          style={[
            fieldStyles.input,
            {
              backgroundColor: c.inputBg,
              borderColor: c.border,
              color: c.text,
            },
          ]}
          placeholder={placeholder}
          placeholderTextColor={c.textFaint}
          value={form[key]}
          onChangeText={(v) =>
            onChange(key, key === "goalName" ? v : normalizeDecimalInput(v))
          }
          keyboardType={key === "goalName" ? "default" : "decimal-pad"}
          returnKeyType="done"
        />
        {hint ? (
          <Text style={[fieldStyles.hint, { color: c.textFaint }]}>{hint}</Text>
        ) : null}
      </View>
    ),
    [c, form, onChange],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={() => {
        Keyboard.dismiss();
        onClose();
      }}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Pressable
        style={styles.backdrop}
        onPress={() => {
          Keyboard.dismiss();
          onClose();
        }}
      >
        <View style={[styles.backdropFill, { backgroundColor: c.overlay }]} />
      </Pressable>

      <Animated.View
        style={[
          styles.sheet,
          { backgroundColor: c.surface, transform: [{ translateY }] },
        ]}
      >
        <TouchableOpacity
          style={styles.handleArea}
          onPress={onClose}
          activeOpacity={0.7}
        >
          <View style={[styles.handle, { backgroundColor: c.border }]} />
        </TouchableOpacity>

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={0}
        >
          <KeyboardAwareScrollView
            keyboardActive={visible}
            basePaddingBottom={spacing.lg}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { color: c.text }]}>
              {t("mobileTools.realityCheck.sheetTitle")}
            </Text>
            <Text style={[styles.subtitle, { color: c.textMuted }]}>
              {t("mobileTools.realityCheck.sheetSubtitle")}
            </Text>

            {field(
              t("mobileTools.realityCheck.goalName"),
              "goalName",
              t("mobileTools.realityCheck.goalNamePlaceholder"),
            )}
            {field(
              t("mobileTools.realityCheck.goalAmount", { currency: CUR }),
              "goalAmount",
              t("mobileTools.realityCheck.example", { value: "10000" }),
            )}
            {field(
              t("mobileTools.realityCheck.timeline"),
              "months",
              t("mobileTools.realityCheck.example", { value: "12" }),
            )}
            {field(
              t("mobileTools.realityCheck.alreadySaved", { currency: CUR }),
              "currentSaved",
              t("mobileTools.realityCheck.example", { value: "1000" }),
            )}

            <View style={[styles.sectionDivider, { borderColor: c.border }]}>
              <Text style={[styles.sectionLabel, { color: c.textMuted }]}>
                {t("mobileTools.realityCheck.incomeRange")}
              </Text>
            </View>
            {field(
              t("mobileTools.realityCheck.incomeLow", { currency: CUR }),
              "incomeLow",
              t("mobileTools.realityCheck.example", { value: "2800" }),
              t("mobileTools.realityCheck.incomeLowHint"),
            )}
            {field(
              t("mobileTools.realityCheck.incomeHigh", { currency: CUR }),
              "incomeHigh",
              t("mobileTools.realityCheck.example", { value: "3200" }),
              t("mobileTools.realityCheck.incomeHighHint"),
            )}

            <View style={[styles.sectionDivider, { borderColor: c.border }]}>
              <Text style={[styles.sectionLabel, { color: c.textMuted }]}>
                {t("mobileTools.realityCheck.expenseRange")}
              </Text>
            </View>
            {field(
              t("mobileTools.realityCheck.expenseLow", { currency: CUR }),
              "expenseLow",
              t("mobileTools.realityCheck.example", { value: "1900" }),
              t("mobileTools.realityCheck.expenseLowHint"),
            )}
            {field(
              t("mobileTools.realityCheck.expenseHigh", { currency: CUR }),
              "expenseHigh",
              t("mobileTools.realityCheck.example", { value: "2200" }),
              t("mobileTools.realityCheck.expenseHighHint"),
            )}
          </KeyboardAwareScrollView>

          <View
            style={[
              styles.footer,
              { backgroundColor: c.surface, borderTopColor: c.border },
            ]}
          >
            <Pressable
              onPress={onCalculate}
              style={({ pressed }) => [
                styles.calcBtn,
                { backgroundColor: c.primary, opacity: pressed ? 0.85 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Text style={[styles.calcBtnText, { color: c.textOnPrimary }]}>
                {t("tools.savingsCalc.calculate")}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

const fieldStyles = StyleSheet.create({
  wrapper: { gap: spacing.xs },
  label: {
    fontSize: typography.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: typography.base,
  },
  hint: { fontSize: typography.xs },
});

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: "flex-end" },
  backdropFill: { flex: 1 },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: SCREEN_HEIGHT,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: "hidden",
  },
  handleArea: { alignItems: "center", paddingVertical: spacing.md },
  handle: { width: 36, height: 4, borderRadius: 2 },
  content: { padding: spacing.xl, gap: spacing.lg },
  title: { fontSize: typography.xl, fontWeight: "700" },
  subtitle: { fontSize: typography.sm, marginTop: -spacing.xs },
  sectionDivider: {
    borderTopWidth: 1,
    paddingTop: spacing.lg,
    marginTop: spacing.xs,
  },
  sectionLabel: {
    fontSize: typography.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  calcBtn: {
    borderRadius: radius.full,
    paddingVertical: spacing.lg,
    alignItems: "center",
  },
  calcBtnText: { fontSize: typography.base, fontWeight: "700" },
});
