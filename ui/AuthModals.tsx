// Sprint S8 Runde 3: die Anmelde-Overlays der Shell.
//
// LoginScreen (Remote-Browser per noVNC fuer Connectoren) und PairGateModal
// (Geraete-Kopplung, auf iOS zusaetzlich "Sign in with Apple"). Beide Overlays
// liegen in eigenen Dateien, hier ist nur die Verdrahtung; der Zustand bleibt in
// App.tsx. Kein eigener State, keine Stile, kein Import aus App.tsx.
import LoginScreen from "../LoginScreen";
import { PairGateModal } from "./PairGate";

export type AuthModalsProps = {
  // Login-Browser (Connectoren)
  loginVisible: boolean;
  /** Titelzeile "Anmelden: <Backend>". */
  loginTitle: string;
  /** Ticket-URL der laufenden Sitzung (null = keine). */
  loginUrl: string | null;
  loginBusy: boolean;
  loginStatus: string | null;
  onFinishLogin: () => void;
  onCancelLogin: () => void;

  // Geraete-Kopplung
  pairVisible: boolean;
  pairName: string;
  pairCode: string;
  pairError: string;
  pairBusy: boolean;
  onChangePairName: (value: string) => void;
  onChangePairCode: (value: string) => void;
  onSubmitPair: () => void;
  onAppleLogin: () => void;
  onSkipPair: () => void;
};

/** Login-Browser und Geraete-Kopplung. */
export function AuthModals({
  loginVisible,
  loginTitle,
  loginUrl,
  loginBusy,
  loginStatus,
  onFinishLogin,
  onCancelLogin,
  pairVisible,
  pairName,
  pairCode,
  pairError,
  pairBusy,
  onChangePairName,
  onChangePairCode,
  onSubmitPair,
  onAppleLogin,
  onSkipPair,
}: AuthModalsProps) {
  return (
    <>
      {/* Login-Screen: Remote-Browser (noVNC) fuer Connectoren */}
      <LoginScreen
        visible={loginVisible}
        title={loginTitle}
        url={loginUrl}
        busy={loginBusy}
        status={loginStatus}
        onFinish={onFinishLogin}
        onCancel={onCancelLogin}
      />
      {/* Geräte-Kopplung — erscheint ohne gültiges Geräte-Token */}
      <PairGateModal
        visible={pairVisible}
        name={pairName}
        code={pairCode}
        error={pairError}
        busy={pairBusy}
        onChangeName={onChangePairName}
        onChangeCode={onChangePairCode}
        onSubmit={onSubmitPair}
        onApple={onAppleLogin}
        onSkip={onSkipPair}
      />
    </>
  );
}
