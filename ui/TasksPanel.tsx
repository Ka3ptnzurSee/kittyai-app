// Aufgaben- und Routinen-Tab (Sprint S8: unverändert aus App.tsx ausgelagert).
// Reine Darstellung — Eingaben und Aktionen kommen als Props.
import { ScrollView, Text, TextInput, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { cronLabel, WEEKDAYS_DE, type CronPreset } from "../lib";
import { SCHEDULE_PRESETS } from "../lib/appConst";
import { colors } from "../theme";
import { styles } from "../styles";
import type { Task, Schedule } from "../lib/appTypes";

/** Eine Langzeit-Aufgabe als Karte (Status-Badge + Ergebnis-Vorschau). */
export function TaskCard({ task }: { task: Task }) {
  const statusInfo: Record<string, { label: string; color: string }> = {
    pending: { label: "wartet", color: colors.muted },
    running: { label: "läuft…", color: colors.accent },
    done: { label: "fertig", color: colors.success },
    error: { label: "fehler", color: colors.danger },
  };
  const s = statusInfo[task.status] || statusInfo.pending;
  return (
    <View key={task.id} style={styles.taskCard}>
      <View style={styles.taskHeader}>
        <Text style={styles.taskMessage} numberOfLines={2}>{task.message}</Text>
        <View style={[styles.taskBadge, { backgroundColor: s.color }]}>
          <Text style={styles.taskBadgeText}>{s.label}</Text>
        </View>
      </View>
      {task.result ? (
        <Text style={styles.taskResult} numberOfLines={4}>{task.result}</Text>
      ) : null}
    </View>
  );
}

export function TasksPanel({
  taskInput,
  onChangeTaskInput,
  taskList,
  onAddTask,
  schedInput,
  onChangeSchedInput,
  schedPreset,
  onChangeSchedPreset,
  schedTime,
  onChangeSchedTime,
  schedDay,
  onChangeSchedDay,
  schedDom,
  onChangeSchedDom,
  schedCustomCron,
  onChangeSchedCustomCron,
  scheduleList,
  onAddSchedule,
  onDeleteSchedule,
}: {
  taskInput: string;
  onChangeTaskInput: (value: string) => void;
  taskList: Task[];
  onAddTask: () => void;
  schedInput: string;
  onChangeSchedInput: (value: string) => void;
  schedPreset: CronPreset | "custom";
  onChangeSchedPreset: (preset: CronPreset | "custom") => void;
  schedTime: string;
  onChangeSchedTime: (value: string) => void;
  schedDay: number;
  onChangeSchedDay: (day: number) => void;
  schedDom: string;
  onChangeSchedDom: (value: string) => void;
  schedCustomCron: string;
  onChangeSchedCustomCron: (value: string) => void;
  scheduleList: Schedule[];
  onAddSchedule: () => void;
  onDeleteSchedule: (id: string) => void;
}) {
  return (
    <>
      <View style={styles.taskInputBar}>
        <TextInput
          style={styles.input}
          value={taskInput}
          onChangeText={onChangeTaskInput}
          placeholder="Langzeit-Aufgabe an KittyAI …"
          placeholderTextColor={colors.muted}
          multiline
        />
        <Pressable onPress={onAddTask} disabled={!taskInput.trim()} style={[styles.sendBtn, !taskInput.trim() && styles.sendBtnDisabled]} accessibilityRole="button" accessibilityLabel="Aufgabe hinzufügen">
          <Ionicons name="arrow-up" size={20} color="#ffffff" />
        </Pressable>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        <Text style={styles.taskHint}>
          Aufgaben laufen im Hintergrund auf dem Server. Du bekommst eine Push-Nachricht, wenn eine fertig ist.
        </Text>
        {taskList.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Noch keine Aufgaben</Text>
          </View>
        ) : (
          taskList.map((t) => <TaskCard key={t.id} task={t} />)
        )}

        <View style={styles.schedSection}>
          <Text style={styles.schedHeader}>Routinen (wiederkehrend)</Text>
          <TextInput
            style={styles.schedMessageInput}
            value={schedInput}
            onChangeText={onChangeSchedInput}
            placeholder="Routine, z. B. „Fasse jeden Morgen meine Termine zusammen“"
            placeholderTextColor={colors.muted}
            multiline
          />
          <View style={styles.schedPresets}>
            {SCHEDULE_PRESETS.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => onChangeSchedPreset(p.id)}
                style={[styles.schedChip, schedPreset === p.id && styles.schedChipActive]}
                accessibilityRole="button" accessibilityLabel={p.label} accessibilityState={{ selected: schedPreset === p.id }}>
                <Text style={[styles.schedChipText, schedPreset === p.id && styles.schedChipTextActive]}>{p.label}</Text>
              </Pressable>
            ))}
          </View>
          {schedPreset !== "hourly" && schedPreset !== "custom" ? (
            <View style={styles.schedRow}>
              <Text style={styles.schedLabel}>Uhrzeit</Text>
              <TextInput
                style={styles.schedField}
                value={schedTime}
                onChangeText={onChangeSchedTime}
                placeholder="09:00"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {schedPreset === "weekly" ? (
                <View style={styles.schedDays}>
                  {WEEKDAYS_DE.map((d, i) => (
                    <Pressable
                      key={d} accessibilityRole="button" accessibilityLabel={`Wochentag ${d}`} accessibilityState={{ selected: schedDay === i }}
                      onPress={() => onChangeSchedDay(i)}
                      style={[styles.dayChip, schedDay === i && styles.dayChipActive]}
                    >
                      <Text style={[styles.dayChipText, schedDay === i && styles.dayChipTextActive]}>{d}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {schedPreset === "monthly" ? (
                <TextInput
                  style={styles.schedField}
                  value={schedDom}
                  onChangeText={onChangeSchedDom}
                  placeholder="Tag"
                  keyboardType="number-pad"
                />
              ) : null}
            </View>
          ) : null}
          {schedPreset === "custom" ? (
            <TextInput
              style={styles.schedField}
              value={schedCustomCron}
              onChangeText={onChangeSchedCustomCron}
              placeholder="Cron: Minute Stunde Tag Monat Wochentag (z. B. 30 7 * * *)"
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : null}
          <Pressable
            onPress={onAddSchedule}
            disabled={!schedInput.trim()}
            style={[styles.schedAddBtn, !schedInput.trim() && styles.sendBtnDisabled]}
            accessibilityRole="button" accessibilityLabel="Zeitplan">
            <View style={styles.chipRow}>
              <Ionicons name="time-outline" size={15} color="#fff" />
              <Text style={styles.schedAddText}>Routine anlegen</Text>
            </View>
          </Pressable>
          {scheduleList.length > 0 ? (
            <View style={styles.schedList}>
              {scheduleList.map((s) => (
                <View key={s.id} style={styles.schedCard}>
                  <View style={styles.schedCardText}>
                    <Text style={styles.schedCardLabel}>{cronLabel(s.cron)}</Text>
                    <Text style={styles.schedCardMsg} numberOfLines={2}>{s.message}</Text>
                  </View>
                  <Pressable onPress={() => onDeleteSchedule(s.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zeitplan löschen">
                    <Ionicons name="close" size={14} color={colors.danger} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </>
  );
}
