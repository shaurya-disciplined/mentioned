import type { Language } from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { useCrisis, useCrisisOpen } from "../../ui/crisis";

export function crisisPauseMessage(language: Language): string {
  if (language === "hi") {
    return "यह बात साझा करने के लिए धन्यवाद। हमने आगे के सवाल अभी रोक दिए हैं। अगर आपको अभी किसी से बात करने की ज़रूरत है, तो कृपया टेली-मानस (14416) या इमरजेंसी (112) पर संपर्क करें। आपके शब्द यहाँ सुरक्षित हैं, और आगे क्या करना है यह आप तय कर सकते हैं।";
  }
  if (language === "hinglish") {
    return "Yeh baat share karne ke liye shukriya. Humne aage ke sawal abhi rok diye hain. Agar aapko abhi kisi se baat karni hai, to please Tele-MANAS (14416) ya Emergency (112) par call karein. Aapke words yahin safe hain, aur aage kya karna hai yeh aap choose kar sakte hain.";
  }
  return "Thank you for sharing this. We have paused the questions for now. If you need someone to talk to right now, please reach out to Tele-MANAS (14416) or Emergency (112). Your words are kept here, and you can choose what to do next.";
}

export function crisisAfterPauseMessage(language: Language): string {
  if (language === "hi") {
    return "यह बात साझा करने के लिए धन्यवाद। हमने आगे के रिफ़्लेक्शन नोट्स अभी रोक दिए हैं। अगर आपको अभी किसी से बात करने की ज़रूरत है, तो कृपया टेली-मानस (14416) या इमरजेंसी (112) पर संपर्क करें। आपका ट्रांसक्रिप्ट यहाँ सुरक्षित है, और आगे क्या करना है यह आप तय कर सकते हैं।";
  }
  if (language === "hinglish") {
    return "Yeh baat share karne ke liye shukriya. Humne aage ke session notes abhi rok diye hain. Agar aapko abhi kisi se baat karni hai, to please Tele-MANAS (14416) ya Emergency (112) par call karein. Aapka transcript yahin safe hai, aur aage kya karna hai yeh aap choose kar sakte hain.";
  }
  return "Thank you for sharing this. We have paused the session notes for now. If you need someone to talk to right now, please reach out to Tele-MANAS (14416) or Emergency (112). Your transcript is kept here, and you can choose what to do next.";
}

export function crisisHelplineReminder(language: Language): string {
  if (language === "hi") {
    return "टेली-मानस: 14416 · इमरजेंसी: 112";
  }
  if (language === "hinglish") {
    return "Tele-MANAS: 14416 · Emergency: 112";
  }
  return "Tele-MANAS: 14416 · Emergency: 112";
}

export function CrisisPausePanel({
  language,
  message,
  continueLabel = "Continue",
  saveNoteLabel = "Save as a plain note",
  stopLabel = "Stop for now",
  busy = false,
  onContinue,
  onSaveNote,
  onStop,
}: {
  language: Language;
  message?: string;
  continueLabel?: string;
  saveNoteLabel?: string;
  stopLabel?: string;
  busy?: boolean;
  onContinue: () => void;
  onSaveNote: () => void;
  onStop: () => void;
}) {
  const crisis = useCrisis();
  const crisisOpen = useCrisisOpen();

  return (
    <Card>
      <div className="stack" role="status" aria-live="polite">
        <p>{message ?? crisisPauseMessage(language)}</p>
        <p className="muted">{crisisHelplineReminder(language)}</p>
        <div className="row">
          <Button onClick={onContinue} disabled={busy}>
            {continueLabel}
          </Button>
          <Button onClick={onSaveNote} disabled={busy}>
            {saveNoteLabel}
          </Button>
          <Button onClick={onStop} disabled={busy}>
            {stopLabel}
          </Button>
          {!crisisOpen ? (
            <Button onClick={() => crisis.show()} disabled={busy}>
              Show helpline card
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
