// Geräte-Kopplung (Sprint S8: unverändert aus App.tsx ausgelagert). Erscheint ohne
// gültiges Geräte-Token; auf iOS zusätzlich „Sign in with Apple“.
import { Modal, Platform, Text, TextInput, View } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { Pressable } from "../components";
import { styles } from "../styles";

export function PairGateModal({
  visible,
  name,
  code,
  error,
  busy,
  onChangeName,
  onChangeCode,
  onSubmit,
  onApple,
  onSkip,
}: {
  visible: boolean;
  name: string;
  code: string;
  error: string;
  busy: boolean;
  onChangeName: (value: string) => void;
  onChangeCode: (value: string) => void;
  onSubmit: () => void;
  onApple: () => void;
  onSkip: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => { /* erst nach Kopplung */ }}>
      <View style={styles.pairBackdrop}>
        <View style={styles.pairCard}>
          <Text style={styles.pairTitle}>Mit Server koppeln</Text>
          <Text style={styles.pairHint}>
            Auf dem Server einen Code erzeugen und hier eingeben. Danach merkt sich dieses Gerät sein eigenes Token.
          </Text>
          {Platform.OS === "ios" ? (
            <View style={styles.appleWrap}>
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE}
                cornerRadius={12}
                style={styles.appleButton}
                onPress={onApple}
              />
              <Text style={styles.pairSwitchHint}>Oder Code vom Server eingeben:</Text>
            </View>
          ) : null}
          <TextInput
            style={styles.pairInput}
            value={name}
            onChangeText={onChangeName}
            placeholder="Name des Geräts"
            placeholderTextColor="#7c8698"
            maxLength={40}
          />
          <TextInput
            style={styles.pairCodeInput}
            value={code}
            onChangeText={(t) => onChangeCode(t.replace(/\D/g, "").slice(0, 6))}
            placeholder="000000"
            placeholderTextColor="#7c8698"
            keyboardType="number-pad"
            maxLength={6}
            autoFocus
          />
          {error ? <Text style={styles.pairError}>{error}</Text> : null}
          <Pressable style={styles.pairButton} onPress={onSubmit} disabled={busy} accessibilityRole="button" accessibilityLabel="Koppeln">
            <Text style={styles.pairButtonText}>{busy ? "Koppeln …" : "Koppeln"}</Text>
          </Pressable>
          <Pressable onPress={onSkip} style={styles.pairSkip} accessibilityRole="button" accessibilityLabel="Später koppeln">
            <Text style={styles.pairSkipText}>Später</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
