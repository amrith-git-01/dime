import { Check } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fontFamilies, spacing } from "@/constants";
import { triggerHaptic } from "@/lib/haptics/nativeHaptics";
import { createThemedStyles, useTheme } from "@/theme";

import { TextField } from "../TextField/TextField";

export type SearchListProps<T> = {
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
  searchPlaceholder?: string;
  emptyMessage?: string;
};

/** Lower case without accents, so "sao" finds "São Tomé". */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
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

/**
 * The body of a full-screen picker page (the header comes from the stack): a search field and a
 * long, virtualized list of choices (countries, currencies, time zones). Generic over the item;
 * the key, label and search text are read through accessors. Rows are buttons that report their
 * selected state. The list opens scrolled to the selected row. The search field is not focused on
 * open; the page keeps clear of the keyboard and the bottom edge (the stack header clears the top).
 */
const ROW_PADDING_VERTICAL = spacing.sm;
const LABEL_LINE_HEIGHT = 22;
const SECONDARY_LINE_HEIGHT = 20;
const MIN_ROW_HEIGHT = 52;
/** At this text size and above a label may take two lines, so long names are not cut off. */
const LARGE_TEXT_SCALE = 1.3;
/** Rows shown above the selected one when the list opens on it. */
const CONTEXT_ROWS_ABOVE = 3;

/**
 * Every row has the same height, worked out from the text size, so the list knows where any row
 * is without measuring it: it can open straight on the selected row.
 */
export function searchRowLayout(fontScale: number): { height: number; labelLines: number } {
  const labelLines = fontScale >= LARGE_TEXT_SCALE ? 2 : 1;
  const text = (LABEL_LINE_HEIGHT * labelLines + SECONDARY_LINE_HEIGHT) * fontScale;
  return {
    height: Math.max(MIN_ROW_HEIGHT, Math.ceil(text + ROW_PADDING_VERTICAL * 2)),
    labelLines,
  };
}

export function SearchList<T>({
  items,
  getKey,
  getLabel,
  getSecondary,
  getSearchText,
  selectedKey,
  onSelect,
  searchPlaceholder = "Search",
  emptyMessage = "No matches",
}: SearchListProps<T>) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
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

  // Open on the selected row, not at the top: with fixed row heights the list renders its first
  // window right there (a few rows above it for context), so it never starts at the top and
  // scrolls. Fixed at mount: later searches start at the top as usual.
  const { fontScale } = useWindowDimensions();
  const { height: rowHeight, labelLines } = searchRowLayout(fontScale);
  const [startIndex] = useState(() =>
    selectedIndex > CONTEXT_ROWS_ABOVE ? selectedIndex - CONTEXT_ROWS_ABOVE : undefined,
  );
  const handleQueryChange = (text: string) => {
    setQuery(text);
    // New results start at the top, not wherever the full list was scrolled to.
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const getItemLayout = (_data: ArrayLike<T> | null | undefined, index: number) => ({
    length: rowHeight,
    offset: rowHeight * index,
    index,
  });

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
        style={({ pressed }) => [
          styles.row,
          { height: rowHeight },
          pressed && styles.rowPressed,
        ]}
      >
        <View style={styles.rowText}>
          <Text style={styles.rowLabel} numberOfLines={labelLines}>
            {getLabel(item)}
          </Text>
          {secondary ? (
            <Text style={styles.rowSecondary} numberOfLines={1}>
              {secondary}
            </Text>
          ) : null}
        </View>
        {selected ? (
          <Check size={20} color={colors.accentText} strokeWidth={2.5} />
        ) : null}
      </Pressable>
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <View style={styles.search}>
        <TextField
          label={searchPlaceholder}
          hideLabel
          placeholder={searchPlaceholder}
          value={query}
          onChangeText={handleQueryChange}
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
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, spacing.lg) }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={16}
        windowSize={9}
        style={styles.list}
        getItemLayout={getItemLayout}
        // Only for the full list: a filtered list is shorter than the start row.
        initialScrollIndex={query === "" ? startIndex : undefined}
        ListEmptyComponent={
          <Text accessibilityLiveRegion="polite" style={styles.empty}>
            {emptyMessage}
          </Text>
        }
      />
    </KeyboardAvoidingView>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  root: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  search: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  list: {
    flex: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: ROW_PADDING_VERTICAL,
    paddingHorizontal: spacing.lg,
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
    lineHeight: LABEL_LINE_HEIGHT,
    color: colors.ink,
  },
  rowSecondary: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    // Room for tall currency symbols (₼, ₾) that a tight line height clips.
    lineHeight: SECONDARY_LINE_HEIGHT,
    color: colors.inkSoft,
  },
  empty: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    fontFamily: fontFamilies.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.inkSoft,
    textAlign: "center",
  },
}));
