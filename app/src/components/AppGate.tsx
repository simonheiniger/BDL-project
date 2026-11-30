import { useLocation } from "react-router-dom";
import { hasWallet, isMobile } from "../nfc";
import { isNative } from "../native";

/** Name der APK unter /public (wird von `npm run native:apk` dorthin kopiert) */
export const APK_URL = "/bdl-pets.apk";

/**
 * Handy-Browser: statt der PC-Web-App wird die Android-App angeboten.
 * Ausnahmen: die Handy-App selbst, Wallet-Browser (MetaMask) und /nfc (Chip programmieren).
 */
export function AppGate({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  if (isNative || !isMobile() || hasWallet() || pathname.startsWith("/nfc")) return <>{children}</>;
  const android = /Android/i.test(navigator.userAgent);
  return (
    <div className="app">
      <main style={{ paddingTop: 20 }}>
        <section className="card hero">
          <div className="row" style={{ marginBottom: 12 }}>
            <img
              src="/gallery/01.svg"
              alt="BDL Pet"
              width={64}
              height={64}
              className="pixel"
              style={{ borderRadius: 6, border: "2px solid var(--accent)", background: "#131026" }}
            />
            <div>
              <h1 style={{ marginBottom: 2 }}>BDL Pets App</h1>
              <div className="xs muted">Pflege deine Pets direkt per NFC am 3D-Haus</div>
            </div>
          </div>

          {android ? (
            <div className="stack">
              <p className="small mb-0">
                Für das Handy gibt es unsere eigene App. Damit hältst du dein Handy einfach ans 3D-Haus und fütterst deine
                Tiere mit einem Tipp!
              </p>
              <a className="btn primary full" href={APK_URL} download="bdl-pets.apk">
                ⬇️ Android-App herunterladen (APK)
              </a>

              <div className="stack-sm mt-1">
                <div className="onboarding-step">
                  <span className="step-num">1</span>
                  <div className="small">
                    <strong>Datei öffnen:</strong> Tippe oben auf „Herunterladen“ und öffne danach <code>bdl-pets.apk</code>.
                  </div>
                </div>
                <div className="onboarding-step">
                  <span className="step-num">2</span>
                  <div className="small">
                    <strong>Installation erlauben:</strong> Falls Android nachfragt, tippe auf „Aus dieser Quelle zulassen“ und
                    dann „Installieren“.
                  </div>
                </div>
                <div className="onboarding-step">
                  <span className="step-num">3</span>
                  <div className="small">
                    <strong>Mit PC verbinden:</strong> Öffne BDL Pets am PC → „📱 Handy koppeln“ → QR-Code scannen oder
                    8-stelligen Code eintippen.
                  </div>
                </div>
              </div>

              <p className="muted xs mb-0">
                💡 <strong>Schon installiert?</strong> Halte einfach dein Handy an den NFC-Chip deines 3D-Hauses oder scanne
                den Kopplungs-QR am PC – die App öffnet sich dann automatisch.
              </p>
            </div>
          ) : (
            <div className="stack">
              <p className="small">
                Die Handy-App zum NFC-Pflegen gibt es aktuell nur für <strong>Android</strong>.
              </p>
              <p className="small muted">
                Am iPhone oder iPad öffne BDL Pets am besten am <strong>PC</strong> (mit MetaMask) oder direkt im eingebauten
                Browser der <strong>MetaMask-App</strong>.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
