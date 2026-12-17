// Sprint S8 Runde 3: der Plugins-Tab als eigene Komponente.
//
// Aufbau unveraendert: Unterleiste (Connectoren · Skills · Agenten · Workflows ·
// Aufgaben), darunter der passende Bereich. Die Panele selbst liegen in
// ui/PluginsPanel.tsx und ui/TasksPanel.tsx — hier ist nur die Auswahl.
// Stile aus styles.ts, Texte/a11y unveraendert, kein Import aus App.tsx.
import { ScrollView, Text, View } from "react-native";
import { Pressable } from "../components";
import { styles } from "../styles";
import { PLUGIN_TABS } from "../lib/appConst";
import { ConnectorsPanel, MetaList } from "./PluginsPanel";
import { TasksPanel } from "./TasksPanel";
import type { Connector, ConnectedPlatform, SkillMeta, AgentMeta, WorkflowMeta, Task, Schedule } from "../lib/appTypes";
import type { CronPreset } from "../lib";

/** Schluessel der Unter-Tabs — abgeleitet aus PLUGIN_TABS (neuer Tab = tsc-Fehler hier). */
export type PluginsTabKey = (typeof PLUGIN_TABS)[number]["key"];

export type PluginsTabViewProps = {
  pluginsTab: PluginsTabKey;
  onPickTab: (key: PluginsTabKey) => void;

  // Aufgaben/Routinen (ui/TasksPanel.tsx)
  taskInput: string;
  onChangeTaskInput: (v: string) => void;
  taskList: Task[];
  onAddTask: () => void;
  schedInput: string;
  onChangeSchedInput: (v: string) => void;
  schedPreset: CronPreset | "custom";
  onChangeSchedPreset: (v: CronPreset | "custom") => void;
  schedTime: string;
  onChangeSchedTime: (v: string) => void;
  schedDay: number;
  onChangeSchedDay: (day: number) => void;
  schedDom: string;
  onChangeSchedDom: (v: string) => void;
  schedCustomCron: string;
  onChangeSchedCustomCron: (v: string) => void;
  scheduleList: Schedule[];
  onAddSchedule: () => void;
  onDeleteSchedule: (id: string) => void;

  // Connectoren/Skills/Agenten/Workflows (ui/PluginsPanel.tsx)
  platforms: ConnectedPlatform[];
  mcpConnectors: Connector[];
  eigeneConnectors: Connector[];
  connectorForm: { name: string; agent: string; description: string };
  onChangeConnectorForm: (patch: Partial<{ name: string; agent: string; description: string }>) => void;
  loginBusy: boolean;
  onLogin: (backend: string, name: string) => void;
  onDeleteConnector: (id: string) => void;
  onAddConnector: () => void;
  skills: SkillMeta[];
  agents: AgentMeta[];
  workflows: WorkflowMeta[];
};

/** Plugins-Tab: Unterleiste plus der gewaehlte Bereich (Aufgaben oder Meta-Listen). */
export function PluginsTabView(props: PluginsTabViewProps) {
  const { pluginsTab } = props;
  return (
    <>
      <View style={styles.pluginsSubTabs}>
        {PLUGIN_TABS.map((p) => (
          <Pressable key={p.key} accessibilityRole="tab" accessibilityLabel={p.label} accessibilityState={{ selected: pluginsTab === p.key }} onPress={() => props.onPickTab(p.key)} style={[styles.pluginsSubTab, pluginsTab === p.key && styles.pluginsSubTabActive]}>
            <Text style={[styles.pluginsSubTabText, pluginsTab === p.key && styles.pluginsSubTabTextActive]}>{p.label}</Text>
          </Pressable>
        ))}
      </View>
      {pluginsTab === "tasks" ? (
        <TasksPanel
          taskInput={props.taskInput}
          onChangeTaskInput={props.onChangeTaskInput}
          taskList={props.taskList}
          onAddTask={props.onAddTask}
          schedInput={props.schedInput}
          onChangeSchedInput={props.onChangeSchedInput}
          schedPreset={props.schedPreset}
          onChangeSchedPreset={props.onChangeSchedPreset}
          schedTime={props.schedTime}
          onChangeSchedTime={props.onChangeSchedTime}
          schedDay={props.schedDay}
          onChangeSchedDay={props.onChangeSchedDay}
          schedDom={props.schedDom}
          onChangeSchedDom={props.onChangeSchedDom}
          schedCustomCron={props.schedCustomCron}
          onChangeSchedCustomCron={props.onChangeSchedCustomCron}
          scheduleList={props.scheduleList}
          onAddSchedule={props.onAddSchedule}
          onDeleteSchedule={props.onDeleteSchedule}
        />
      ) : (
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {pluginsTab === "connectors" ? (
            <ConnectorsPanel
              platforms={props.platforms}
              mcpConnectors={props.mcpConnectors}
              eigeneConnectors={props.eigeneConnectors}
              form={props.connectorForm}
              onChangeForm={props.onChangeConnectorForm}
              loginBusy={props.loginBusy}
              onLogin={props.onLogin}
              onDeleteConnector={props.onDeleteConnector}
              onAddConnector={props.onAddConnector}
            />
          ) : pluginsTab === "skills" ? <MetaList list={props.skills} title="Skills" /> : pluginsTab === "agents" ? <MetaList list={props.agents} title="Agenten" /> : <MetaList list={props.workflows} title="Workflows" />}
        </ScrollView>
      )}
    </>
  );
}
