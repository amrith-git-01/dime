import { Check, X } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fontFamilies, radius, spacing } from "@/constants";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { createThemedStyles, useTheme } from "@/theme";

import { TextField } from "../TextField/TextField";

export type SearchSheetProps<T> = {
  visible: boolean;
  title: string;
  items: readonly T[];
  /** Stable id of an item; the selected row is the one whose key equals `selectedKey`. */
  getKey: (item: T) => string;
  getLabel: (item: T) => string;
  /** Smaller text under the label (a code, a region). */
  getSecondary?: (item: T) => string | undefined;
  /** Extra words the search also matches (defaults to the label and secondary text). */
  getSearchText?: (item: T) => string;
  selectedKey: string | null | undefined;
  onSelect: (item: T) => void;
  onClose: () => void;
  searchPlaceholder?: string;
  emptyMessage?: string;
};

/** Lower case without accents, so "sao" finds "São Tomé". */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Items whose search text contains every word of the query (all items for an empty query). */
export function filterSearchItems<T>(
  items: readonly T[],
  query: string,
  getSearchText: (item: T) => string,
): T[] {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [...items];
  }
  return items.filter((item) => {
    const text = normalizeSearch(getSearchText(item));
    return words.every((word) => text.includes(word));
  });
}

const SHEET_MAX_HEIGHT_SHARE = 0.9;
const SHEET_MIN_HEIGHT = 320;

type SheetBodyProps<T> = Omit<SearchSheetProps<T>, "visible">;

function SheetBody<T>({
  title,
  items,
  getKey,
  getLabel,
  getSecondary,
  getSearchText,
  selectedKey,
  onSelect,
  onClose,
  searchPlaceholder = "Search",
  emptyMessage = "No matches",
}: SheetBodyProps<T>) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [query, setQuery] = useState("");
  const listRef = useRef<FlatList<T>>(null);

  const searchText = useCallback(
    (item: T) =>
      getSearchText
        ? getSearchText(item)
        : `${getLabel(item)} ${getSecondary?.(item) ?? ""}`,
    [getLabel, getSearchText, getSecondary],
  );
  const visibleItems = useMemo(
    () => filterSearchItems(items, query, searchText),
    [items, query, searchText],
  );
  const selectedIndex =
    selectedKey == null || query.trim() !== ""
      ? -1
      : visibleItems.findIndex((item) => getKey(item) === selectedKey);

  // Open on the selected row: a long list (time zones) would otherwise start at the top. Done on
  // the list's first layout, not on mount: inside the sliding Modal the list has no size yet.
  const didInitialScroll = useRef(false);
  const scrollToSelected = (animated: boolean) => {
    listRef.current?.scrollToIndex({ index: selectedIndex, animated, viewPosition: 0.35 });
  };
  const handleListLayout = () => {
    if (didInitialScroll.current) {
      return;
    }
    didInitialScroll.current = true;
    if (selectedIndex > 0) {
      scrollToSelected(false);
    }
  };

  const renderItem = ({ item }: ListRenderItemInfo<T>) => {
    const key = getKey(item);
    const selected = key === selectedKey;
    const secondary = getSecondary?.(item);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          secondary ? `${getLabel(item)}, ${secondary}` : getLabel(item)
        }
        accessibilityState={{ selected }}
        onPress={() => {
          void triggerHaptic();
          onSelect(item);
        }}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>{getLabel(item)}</Text>
          {secondary ? <Text style={styles.rowSecondary}>{secondary}</Text> : null}
        </View>
        {selected ? (
          <Check size={20} color={colors.accentText} strokeWidth={2.5} />
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={styles.backdrop}
        onPress={onClose}
      />
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={styles.slot}>
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: windowHeight * SHEET_MAX_HEIGHT_SHARE,
              paddingBottom: Math.max(insets.bottom, spacing.md),
            },
          ]}
        >
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              onPress={onClose}
              style={styles.closeButton}
            >
              <X size={20} color={colors.inkSoft} strokeWidth={1.75} />
            </Pressable>
          </View>
          <View style={styles.search}>
            <TextField
              label={searchPlaceholder}
              hideLabel
              placeholder={searchPlaceholder}
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>
          <FlatList
            ref={listRef}
            data={visibleItems}
            keyExtractor={getKey}
            renderItem={renderItem}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={16}
            windowSize={9}
            onLayout={handleListLayout}
            onScrollToIndexFailed={(info) => {
              // The row is past what has rendered: jump near it, then land on it once it exists.
              listRef.current?.scrollToOffset({
                offset: info.averageItemLength * info.index,
                animated: false,
              });
              setTimeout(() => {
                if (info.index < visibleItems.length) {
                  listRef.current?.scrollToIndex({
                    index: info.index,
                    animated: false,
                    viewPosition: 0.35,
                  });
                }
              }, 50);
            }}
            ListEmptyComponent={
              <Text accessibilityLiveRegion="polite" style={styles.empty}>
                {emptyMessage}
              </Text>
            }
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/**
 * A bottom sheet with a title, a search field and a long list of choices: countries, currencies,
 * time zones. Generic over the item; the search text, label and key are read through accessors.
 * The list rows are buttons that report their selected state. Back (Android) and a tap outside
 * close it. The query starts empty every time the sheet opens.
 */
export function SearchSheet<T>({ visible, ...body }: SearchSheetProps<T>) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={body.onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SheetBody {...body} />
    </Modal>
  );
}

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  root: {
    flex: 1,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.overlays.scrim,
  },
  slot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    minHeight: SHEET_MIN_HEIGHT,
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: spacing.lg,
    ...shadows.sheet,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  title: {
    flex: 1,
    fontFamily: fontFamilies.semiBold,
    fontSize: 20,
    lineHeight: 26,
    color: colors.ink,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 52,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  rowPressed: {
    backgroundColor: colors.surfaceSunken,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    fontFamily: fontFamilies.medium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  rowSecondary: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    // Room for tall currency symbols (₼, ₾) that a tight line height clips.
    lineHeight: 20,
    color: colors.inkSoft,
  },
  empty: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    fontFamily: fontFamilies.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.inkSoft,
    textAlign: "center",
  },
}));
