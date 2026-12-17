// Plugins-Tab (Sprint S8: unverändert aus App.tsx ausgelagert): Plattform-Status,
// MCP-Connectoren, eigene Connectoren und die Meta-Listen (Skills/Agenten/Workflows).
// Reine Darstellung — Status, Formular und Aktionen kommen als Props.
import { Text, TextInput, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { cronLabel, connectorToolNames } from "../lib";
import { loginBackendFor } from "../lib/appHelpers";
import { colors } from "../theme";
import { styles } from "../styles";
import type { Connector, ConnectedPlatform } from "../lib/appTypes";

// Grün darf nur eins heißen: der Connector hat auf initialize + tools/list geantwortet.
function connectorStatusLabel(c: Connector): string {
  if (c.status === "ok") {
    const tools = typeof c.tools === "number" ? ` · ${c.tools} Tools` : "";
    return `verbunden${tools}${c.server ? ` · ${c.server}` : ""}`;
  }
  if (c.status === "disabled") return "deaktiviert (mcp.json)";
  if (c.status === "timeout") return `keine Antwort${c.detail ? `: ${c.detail}` : ""}`;
  if (c.status === "unknown" || c.status === undefined) return "Status unbekannt";
  return `nicht verbunden${c.detail ? `: ${c.detail}` : ""}`;
}

function connectorDotColor(c: Connector): string {
  if (c.status === "ok") return colors.success;
  if (c.status === "error") return colors.danger;
  if (c.status === "timeout") return colors.warning;
  return colors.muted;
}

function platformStatusLabel(p: ConnectedPlatform): string {
  if (p.status === "ok") return "verbunden";
  if (p.status === "warning") return "teilweise verbunden";
  if (p.status === "unknown" || p.status === undefined) return "ungeprüft";
  return "nicht verbunden";
}

function platformDotColor(p: ConnectedPlatform): string {
  if (p.status === "ok") return colors.success;
  if (p.status === "warning") return colors.warning;
  if (p.status === "unknown" || p.status === undefined) return colors.muted;
  return colors.danger;
}

/** Skills/Agenten/Workflows als einfache Kartenliste. */
export function MetaList({ list, title }: { list: { id: string; name: string; description?: string; cron?: string }[]; title: string }) {
  if (list.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Keine {title}</Text>
        <Text style={styles.emptyText}>Auf dem Server sind aktuell keine {title} verfügbar.</Text>
      </View>
    );
  }
  return (
    <View style={styles.metaList}>
      {list.map((m) => (
        <View key={m.id} style={styles.metaCard}>
          <Text style={styles.metaName}>{m.name}</Text>
          {m.description ? <Text style={styles.metaDesc} numberOfLines={3}>{m.description}</Text> : null}
          {m.cron ? <Text style={styles.metaCron}>{cronLabel(m.cron)}</Text> : null}
        </View>
      ))}
    </View>
  );
}

type ConnectorForm = { name: string; agent: string; description: string };

/** Connectoren-Tab: Plattform-Status, verfügbare MCP-Connectoren, eigene Connectoren. */
export function ConnectorsPanel({
  platforms,
  mcpConnectors,
  eigeneConnectors,
  form,
  onChangeForm,
  loginBusy,
  onLogin,
  onDeleteConnector,
  onAddConnector,
}: {
  platforms: ConnectedPlatform[];
  mcpConnectors: Connector[];
  eigeneConnectors: Connector[];
  form: ConnectorForm;
  onChangeForm: (patch: Partial<ConnectorForm>) => void;
  loginBusy: boolean;
  onLogin: (backend: string, name: string) => void;
  onDeleteConnector: (id: string) => void;
  onAddConnector: () => void;
}) {
  return (
    <View style={styles.connectorsWrap}>
      <Text style={styles.pluginsHint}>Verbundene Apps & Connectoren. Grün = geprüfter Handshake (initialize + tools/list), nicht bloß ein Eintrag in der Konfiguration.</Text>
      <Text style={styles.pluginsSectionTitle}>Verbundene Plattformen</Text>
      {platforms.length === 0 ? (
        <Text style={styles.pluginsEmpty}>Status wird geladen …</Text>
      ) : (
        <View style={styles.metaList}>
          {platforms.map((p) => {
            const backend = loginBackendFor(p.name);
            return (
              <View key={p.id} style={styles.metaCard}>
                <View style={styles.metaCardHeader}>
                  <Text style={styles.metaName}>{p.name}</Text>
                  <View style={[styles.metaDot, { backgroundColor: platformDotColor(p) }]} />
                </View>
                <Text style={styles.metaStatus}>{platformStatusLabel(p)}</Text>
                {p.detail ? <Text style={styles.metaDesc} numberOfLines={2}>{p.detail}</Text> : null}
                {backend ? (
                  <Pressable
                    onPress={() => onLogin(backend, p.name)}
                    disabled={loginBusy}
                    style={styles.loginBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}: im Remote-Browser anmelden`}
                  >
                    <Ionicons name="log-in-outline" size={14} color={colors.accent} />
                    <Text style={styles.loginBtnText}>{p.status === "ok" ? "Neu anmelden" : "Anmelden"}</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
      <Text style={styles.pluginsSectionTitle}>Verfügbare Connectoren</Text>
      {mcpConnectors.length === 0 ? (
        <Text style={styles.pluginsEmpty}>Keine MCP-Connectoren konfiguriert.</Text>
      ) : (
        <View style={styles.metaList}>
          {mcpConnectors.map((c) => {
            // S12: Werkzeugnamen nur zeigen, wenn der Server sie liefert (tools/list).
            // Sonst bleibt es bei der Anzahl aus connectorStatusLabel ("· 3 Tools").
            const toolNames = connectorToolNames(c.toolNames);
            return (
              <View key={c.id} style={styles.metaCard}>
                <View style={styles.metaCardHeader}>
                  <Text style={styles.metaName}>{c.name}</Text>
                  <View style={[styles.metaDot, { backgroundColor: connectorDotColor(c) }]} />
                </View>
                <Text style={styles.metaStatus}>{connectorStatusLabel(c)}</Text>
                {c.description ? <Text style={styles.metaDesc} numberOfLines={3}>{c.description}</Text> : null}
                {toolNames.length > 0 ? (
                  <View style={styles.toolChips}>
                    {toolNames.map((n) => (
                      <View key={n} style={styles.toolChip}>
                        <Text style={styles.toolChipText} numberOfLines={1}>{n}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
      <Text style={styles.pluginsSectionTitle}>Eigene Connectors</Text>
      {eigeneConnectors.length === 0 ? (
        <Text style={styles.pluginsEmpty}>Noch keine eigenen Connectoren.</Text>
      ) : (
        <View style={styles.metaList}>
          {eigeneConnectors.map((c) => (
            <View key={c.id} style={styles.metaCard}>
              <View style={styles.metaCardHeader}>
                <Text style={styles.metaName}>{c.name}</Text>
                <Pressable onPress={() => onDeleteConnector(c.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Connector löschen">
                  <Ionicons name="close" size={14} color={colors.danger} />
                </Pressable>
              </View>
              {c.agent ? <Text style={styles.metaAgent}>Agent: {c.agent}</Text> : null}
              {c.description ? <Text style={styles.metaDesc} numberOfLines={3}>{c.description}</Text> : null}
            </View>
          ))}
        </View>
      )}
      <View style={styles.connectorForm}>
        <Text style={styles.pluginsSectionTitle}>Neuen Connector anlegen</Text>
        <TextInput
          style={styles.schedMessageInput}
          value={form.name}
          onChangeText={(t) => onChangeForm({ name: t })}
          placeholder="Name (z. B. „Instagram-Connector“)"
          placeholderTextColor={colors.muted}
        />
        <TextInput
          style={styles.schedMessageInput}
          value={form.agent}
          onChangeText={(t) => onChangeForm({ agent: t })}
          placeholder="Spezialisierter Agent (z. B. „instagram“)"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TextInput
          style={styles.schedMessageInput}
          value={form.description}
          onChangeText={(t) => onChangeForm({ description: t })}
          placeholder="Beschreibung (optional)"
          placeholderTextColor={colors.muted}
          multiline
        />
        <Pressable onPress={onAddConnector} disabled={!form.name.trim()} style={[styles.schedAddBtn, !form.name.trim() && styles.sendBtnDisabled]} accessibilityRole="button" accessibilityLabel="Connector anlegen">
          <View style={styles.chipRow}>
            <Ionicons name="add" size={15} color="#fff" />
            <Text style={styles.schedAddText}>Connector anlegen</Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}
