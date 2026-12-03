import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import type { RouteProp } from "@react-navigation/native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Keyboard, Platform } from "react-native";

import { MAX_CUSTOM_CATEGORIES } from "@/features/categories/constants/limits";
import { useCategories } from "@/features/categories/hooks/useCategories";
import type { CategoryRow } from "@/features/categories/types";
import { buildManualPreview } from "@/features/outbox/utils/manualPreview";
import { useCounterpartySelect } from "@/features/payees/hooks/useCounterpartySelect";
import { useToast } from "@/features/toast/useToast";
import type { ManualAddDateTimePickerMode } from "@/features/transactions/components";
import { useManualAddScreenLifecycle } from "@/features/transactions/hooks/useManualAddScreenLifecycle";
import { useManualAddTransactionForm } from "@/features/transactions/hooks/useManualAddTransactionForm";
import { useManualSaveFollowUps } from "@/features/transactions/hooks/useManualSaveFollowUps";
import { useSubmitManualTransactionMutation } from "@/features/transactions/hooks/useSubmitManualTransactionMutation";
import { visibleSpendCategories } from "@/features/transactions/utils/manualAddCategoryUtils";
import { scheduledDayOfInstant, scheduledToastMessage } from "@/features/transactions/utils/scheduled";
import type { TransactionKind } from "@/features/transactions/types";
import { useSessionUserId } from "@/hooks/useSessionUserId";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { navigationRef } from "@/navigation/navigationRef";
import type { MainStackParamList } from "@/navigation/types";
import { mergeDateWithTime } from "@/utils/dateTime";
import { MIN_TRANSACTION_DATE, maxTransactionDate } from "@/utils/dates";

type ManualAddRoute = RouteProp<MainStackParamList, "ManualAddTransaction">;

export function useManualAddTransactionScreenModel() {
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const route = useRoute<ManualAddRoute>();
  const { userId } = useSessionUserId();
  const submitMutation = useSubmitManualTransactionMutation();
  const { showToast } = useToast();
  const form = useManualAddTransactionForm(undefined, route.params?.presetDate);
  const {
    amountText,
    brandId,
    buildPayload,
    categoryId,
    changeCounterpartyName,
    clearCategory,
    counterpartyName,
    counterpartyType,
    kind,
    note,
    reset,
    selectCategory,
    setAmountText,
    setBrandId,
    setCounterpartyName,
    setCounterpartyType,
    setKind,
    setNote,
    setTransactionAt,
    setTxType,
    transactionAt,
    txType,
  } = form;
  // The toast outlives this screen, so it navigates through the root ref, not this screen's navigation.
  const followUps = useManualSaveFollowUps({
    onOpenPaidBack: (row) =>
      navigationRef.navigate("Main", {
        screen: "TransactionDetail",
        params: { transaction: row, openPaidBack: true },
      }),
  });

  // A capture that needs the rupee amount (a foreign-currency receipt) opens this form with what was read:
  // the payee and a note, and the keypad ready for the rupee amount.
  const presetPayee = route.params?.presetPayee;
  const presetNote = route.params?.presetNote;
  useEffect(() => {
    if (presetPayee) {
      setCounterpartyName(presetPayee);
    }
    if (presetNote) {
      setNote(presetNote);
    }
  }, [presetNote, presetPayee, setCounterpartyName, setNote]);
  const { categories, isLoading: categoriesLoading } = useCategories("spend");
  const selectCounterparty = useCounterpartySelect({
    txType,
    categoryId,
    categories,
    setCounterpartyName,
    setCounterpartyType,
    setBrandId,
    selectCategory,
  });

  const [amountFocused, setAmountFocused] = useState(false);
  const [iosPickerMode, setIosPickerMode] =
    useState<ManualAddDateTimePickerMode>(null);

  const resetUiState = useCallback(() => {
    setIosPickerMode(null);
    setAmountFocused(false);
  }, []);

  // Opened from the home-screen widget: the amount input takes focus by itself and its focus events
  // drive `amountFocused`, so the first-focus reset must not clear it afterwards.
  const autoFocusAmount = route.params?.focusAmount === true;
  const resetUiOnFirstFocus = useCallback(() => {
    setIosPickerMode(null);
    if (!autoFocusAmount) {
      setAmountFocused(false);
    }
  }, [autoFocusAmount]);

  const { markNavigatedToCreateCategory } = useManualAddScreenLifecycle({
    form: {
      reset,
      selectCategory,
      clearCategory,
      categoryId,
      txType,
    },
    categories,
    navigation,
    returnCategoryId: route.params?.createdCategoryId,
    returnCategoryName: route.params?.createdCategoryName,
    onResetUi: resetUiOnFirstFocus,
    onSubmitMutationReset: submitMutation.reset,
  });

  const customCategoryCount = useMemo(
    () => categories.filter((category) => !category.is_system).length,
    [categories],
  );

  const visibleCategories = useMemo(
    () => visibleSpendCategories(categories, txType),
    [categories, txType],
  );

  const openCreateCustomCategory = useCallback(() => {
    if (customCategoryCount >= MAX_CUSTOM_CATEGORIES) {
      showToast({
        variant: "error",
        message: `Maximum ${MAX_CUSTOM_CATEGORIES} custom categories`,
      });
      return;
    }
    markNavigatedToCreateCategory();
    navigation.navigate("CreateCustomCategory", { origin: "manual-add" });
  }, [
    customCategoryCount,
    markNavigatedToCreateCategory,
    navigation,
    showToast,
  ]);

  const handleClear = useCallback(() => {
    void triggerHaptic();
    Keyboard.dismiss();
    reset();
    resetUiState();
    submitMutation.reset();
  }, [reset, resetUiState, submitMutation]);

  const openAndroidDatePicker = useCallback(() => {
    void triggerHaptic();
    DateTimePickerAndroid.open({
      value: transactionAt,
      mode: "date",
      minimumDate: MIN_TRANSACTION_DATE,
      maximumDate: maxTransactionDate(),
      onChange: (_event, date) => {
        if (date) {
          setTransactionAt((prev) => mergeDateWithTime(date, prev));
        }
      },
    });
  }, [setTransactionAt, transactionAt]);

  const openAndroidTimePicker = useCallback(() => {
    void triggerHaptic();
    DateTimePickerAndroid.open({
      value: transactionAt,
      mode: "time",
      onChange: (_event, date) => {
        if (date) {
          setTransactionAt((prev) => mergeDateWithTime(prev, date));
        }
      },
    });
  }, [setTransactionAt, transactionAt]);

  const onDateRowPress = useCallback(() => {
    if (Platform.OS === "android") {
      openAndroidDatePicker();
    } else {
      void triggerHaptic();
      setIosPickerMode((current) => (current === "date" ? null : "date"));
    }
  }, [openAndroidDatePicker]);

  const onTimeRowPress = useCallback(() => {
    if (Platform.OS === "android") {
      openAndroidTimePicker();
    } else {
      void triggerHaptic();
      setIosPickerMode((current) => (current === "time" ? null : "time"));
    }
  }, [openAndroidTimePicker]);

  const onSave = useCallback(async () => {
    if (!userId) {
      Alert.alert("Sign in required", "Sign in to add a transaction.");
      return;
    }
    const payload = buildPayload();
    if (!payload) {
      Alert.alert(
        "Check fields",
        "Enter a positive amount and a counterparty name.",
      );
      return;
    }
    try {
      const result = await submitMutation.mutateAsync({
        body: payload,
        preview: buildManualPreview(payload, categories),
      });
      if (result.status === "queued") {
        showToast({
          variant: "info",
          message: "Saved offline. It will sync when you're back online.",
        });
      } else {
        // An entry dated ahead is scheduled: say from when it counts. It has no duplicate, recurring or payback follow-up yet.
        const scheduledDay = scheduledDayOfInstant(payload.transaction_at);
        if (scheduledDay) {
          showToast({ variant: "success", message: scheduledToastMessage(scheduledDay) });
        } else if (!followUps(result.posted)) {
          showToast({ variant: "success", message: "Transaction added" });
        }
      }
      navigation.goBack();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save transaction.";
      showToast({
        variant: "error",
        message: message.length > 0 ? message : "Could not save transaction",
        action: {
          label: "Retry",
          onPress: () => {
            void onSave();
          },
        },
      });
    }
  }, [
    buildPayload,
    categories,
    followUps,
    navigation,
    showToast,
    submitMutation,
    userId,
  ]);

  const selectKind = useCallback(
    (next: TransactionKind) => {
      void triggerHaptic();
      setKind(next);
    },
    [setKind],
  );

  const setExpenseType = useCallback(() => {
    void triggerHaptic();
    setTxType("debit");
  }, [setTxType]);

  const setIncomeType = useCallback(() => {
    void triggerHaptic();
    setTxType("credit");
  }, [setTxType]);

  const handleCategoryPress = useCallback(
    (category: CategoryRow, selected: boolean) => {
      void triggerHaptic();
      if (selected) {
        clearCategory();
        return;
      }
      selectCategory(category.id, category.name);
    },
    [clearCategory, selectCategory],
  );

  const handleIosPickerChange = useCallback(
    (mode: "date" | "time", date: Date | undefined) => {
      setIosPickerMode(null);
      if (!date) {
        return;
      }
      if (mode === "date") {
        setTransactionAt((prev) => mergeDateWithTime(date, prev));
        return;
      }
      setTransactionAt((prev) => mergeDateWithTime(prev, date));
    },
    [setTransactionAt],
  );

  return {
    amountText,
    amountFocused,
    autoFocusAmount,
    setAmountText,
    setAmountFocused,
    txType,
    setExpenseType,
    setIncomeType,
    kind,
    selectKind,
    counterpartyType,
    setCounterpartyType,
    counterpartyName,
    changeCounterpartyName,
    brandId,
    selectCounterparty,
    categoriesLoading,
    visibleCategories,
    categoryId,
    handleCategoryPress,
    openCreateCustomCategory,
    addCategoryDisabled: customCategoryCount >= MAX_CUSTOM_CATEGORIES,
    note,
    setNote,
    transactionAt,
    onDateRowPress,
    onTimeRowPress,
    iosPickerMode,
    handleIosPickerChange,
    saveLoading: submitMutation.isPending,
    onSave,
    handleClear,
  };
}
