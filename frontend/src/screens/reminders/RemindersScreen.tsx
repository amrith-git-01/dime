import { StyleSheet, View } from "react-native";

import {
  ReminderActionDialogs,
  RemindersList,
} from "@/features/reminders/components";

import { useRemindersScreenModel } from "./useRemindersScreenModel";

/** The Reminders list: bills to pay and money to collect, with every action of a row. */
export default function RemindersScreen() {
  const model = useRemindersScreenModel();

  return (
    <View style={styles.root}>
      <RemindersList {...model} />
      <ReminderActionDialogs {...model} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
