import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import type { RouteProp } from "@react-navigation/native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, Platform } from "react-native";

import { MAX_CUSTOM_CATEGORIES } from "@/features/categories/constants/limits";
import { useCategories } from "@/features/categories/hooks/useCategories";
import type { CategoryRow } from "@/features/categories/types";
import { useCounterpartySelect } from "@/features/payees/hooks/useCounterpartySelect";
import { useToast } from "@/features/toast/useToast";
import { isTourSampleId } from "@/features/tourPreview";
import type { ManualAddDateTimePickerMode } from "@/features/transactions/components";
import { useManualAddTransactionForm } from "@/features/transactions/hooks/useManualAddTransactionForm";
import { useStaleTransactionHandler } from "@/features/transactions/hooks/useStaleTransactionHandler";
import { useUpdateTransactionMutation } from "@/features/transactions/hooks/useUpdateTransactionMutation";
import { isTransactionStaleError } from "@/features/transactions/utils/staleError";
import { scheduledDayOfInstant, scheduledToastMessage } from "@/features/transactions/utils/scheduled";
import { buildTransactionPatch, patchHasChanges } from "@/features/transactions/utils/transactionPatch";
import type { TransactionKind } from "@/features/transactions/types";
import {
  reconcileEditCategory,
  recurringCategoryOfTransaction,
  visibleSpendCategories,
} from "@/features/transactions/utils/manualAddCategoryUtils";
import { transactionRowToFormState } from "@/features/transactions/utils/transactionRowToFormState";
import { useSessionUserId } from "@/hooks/useSessionUserId";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import type { MainStackParamList } from "@/navigation/types";
import { mergeDateWithTime } from "@/utils/dateTime";
import { MIN_TRANSACTION_DATE, maxTransactionDate } from "@/utils/dates";

type EditRoute = RouteProp<MainStackParamList, "EditTransaction">;

export function useEditTransactionScreenModel() {
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const route = useRoute<EditRoute>();
  const { userId } = useSessionUserId();
  const { showToast } = useToast();
  const transaction = route.params.transaction;
  const { categories, isLoading: categoriesLoading } = useCategories("spend");

  const baseline = useMemo(
    () => (transaction ? transactionRowToFormState(transaction) : undefined),
    [transaction],
  );
  const form = useManualAddTransactionForm(baseline);
  const {
    amountText,
    applySnapshot,
    brandId,
    buildPayload,
    categoryId,
    changeCounterpartyName,
    clearCategory,
    counterpartyName,
    counterpartyType,
    kind,
    note,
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
  const handleStale = useStaleTransactionHandler();
  const selectCounterparty = useCounterpartySelect({
    txType,
    categoryId,
    categories,
    setCounterpartyName,
    setCounterpartyType,
    setBrandId,
    selectCategory,
  });
  const updateMutation = useUpdateTransactionMutation();
  const pendingReturnCategoryIdRef = useRef<string | null>(null);

  const [amountFocused, setAmountFocused] = useState(false);
  const [iosPickerMode, setIosPickerMode] =
    useState<ManualAddDateTimePickerMode>(null);

  useEffect(() => {
    if (transaction) {
      return;
    }
    showToast({ variant: "error", message: "Transaction not found" });
    navigation.goBack();
  }, [navigation, showToast, transaction]);

  useEffect(() => {
    const id = route.params.createdCategoryId;
    if (!id) {
      return;
    }
    pendingReturnCategoryIdRef.current = id;
    selectCategory(id, route.params.createdCategoryName ?? "");
    navigation.setParams({
      createdCategoryId: undefined,
      createdCategoryName: undefined,
    });
  }, [
    navigation,
    route.params.createdCategoryId,
    route.params.createdCategoryName,
    selectCategory,
  ]);

  useEffect(() => {
    const pendingId = pendingReturnCategoryIdRef.current;
    if (!pendingId) {
      return;
    }
    const match = categories.find((category) => category.id === pendingId);
    if (match) {
      selectCategory(match.id, match.name);
      pendingReturnCategoryIdRef.current = null;
    }
  }, [categories, selectCategory]);

  // A row whose category is outside the spend list (posted by a recurring item, or a legacy row, or one
  // whose recurring item was deleted) carries a recurring-scope category. It is not pickable: the editor
  // shows it read-only (until "Change" clears it) and the save sends it unchanged.
  const recurringCategory = useMemo(
    () =>
      categories.length > 0 && transaction?.category_scope !== "spend"
        ? recurringCategoryOfTransaction(transaction, categories)
        : null,
    [categories, transaction],
  );
  const lockedCategory =
    recurringCategory && categoryId === recurringCategory.id
      ? recurringCategory
      : null;

  useEffect(() => {
    const action = reconcileEditCategory({
      categories,
      categoryId,
      txType,
      recurringCategory,
      originalType: transaction?.type,
    });
    if (action.kind === "select") {
      selectCategory(action.category.id, action.category.name);
    } else if (action.kind === "clear") {
      clearCategory();
    }
  }, [
    categories,
    categoryId,
    clearCategory,
    recurringCategory,
    selectCategory,
    transaction?.type,
    txType,
  ]);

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
    navigation.navigate("CreateCustomCategory", {
      origin: "edit-transaction",
    });
  }, [customCategoryCount, navigation, showToast]);

  const handleClear = useCallback(() => {
    if (!baseline) {
      return;
    }
    void triggerHaptic();
    Keyboard.dismiss();
    applySnapshot(baseline);
    setIosPickerMode(null);
    setAmountFocused(false);
    updateMutation.reset();
  }, [applySnapshot, baseline, updateMutation]);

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
    if (transaction && isTourSampleId(transaction.id)) {
      navigation.goBack();
      return;
    }
    if (!userId) {
      Alert.alert("Sign in required", "Sign in to save this transaction.");
      return;
    }
    if (!transaction) {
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
    // Only what changed goes out, guarded by the `updated_at` this edit started from.
    const { detected_via: _ignored, ...next } = payload;
    const body = buildTransactionPatch(transaction, next);
    if (!patchHasChanges(body) && transaction.needs_review !== true) {
      navigation.goBack();
      return;
    }
    try {
      const result = await updateMutation.mutateAsync({
        id: transaction.id,
        body,
        original: transaction,
      });
      const scheduledDay = scheduledDayOfInstant(payload.transaction_at);
      showToast(
        result.status === "queued"
          ? { variant: "info", message: "Saved offline. It will sync when you're back online." }
          : {
              variant: "success",
              message: scheduledDay ? scheduledToastMessage(scheduledDay) : "Transaction updated",
            },
      );
      navigation.goBack();
    } catch (error) {
      if (isTransactionStaleError(error)) {
        // Changed on another device: show what is there now instead of overwriting it.
        handleStale();
        navigation.goBack();
        return;
      }
      const message =
        error instanceof Error ? error.message : "Could not save transaction.";
      if (/not found/i.test(message)) {
        showToast({ variant: "error", message: "Transaction not found." });
        navigation.goBack();
        return;
      }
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
    handleStale,
    navigation,
    showToast,
    transaction,
    updateMutation,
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

  // Releasing the lock: the category is cleared, so the everyday picker shows (income falls back to Income).
  const handleChangeLockedCategory = useCallback(() => {
    void triggerHaptic();
    clearCategory();
  }, [clearCategory]);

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
    lockedCategory,
    handleChangeLockedCategory,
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
    saveLoading: updateMutation.isPending,
    onSave,
    handleClear,
  };
}

