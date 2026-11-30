import { useState, type ReactNode } from "react";
import { MomAvatar } from "../../ui/mom";
import { FaqMomArmchairDrawing } from "./drawings";

type FaqItem = {
  id: string;
  question: string;
  answer: ReactNode;
};

const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: "what-it-does",
    question: "What does Mentioned do?",
    answer:
      "Mention symptoms, medicines, or worries by voice or typing in English, Hindi, or Hinglish. It asks short follow-ups and keeps a dated record.",
  },
  {
    id: "where-data-lives",
    question: "Where does my data live?",
    answer:
      "Records stay in this browser. When you use an AI feature, audio and text go through our server to third-party AI models; our server stores and logs no content.",
  },
  {
    id: "medical-advice",
    question: "Does it diagnose or prescribe?",
    answer: "It never diagnoses or prescribes. Your doctor decides.",
  },
  {
    id: "medicine-clashes",
    question: "Where do medicine clashes come from?",
    answer: "Medicine clashes come from DDInter 2.0 data, not from the AI.",
  },
  {
    id: "visit-recording",
    question: "When are visits recorded?",
    answer: "Visits are recorded only after your doctor agrees.",
  },
  {
    id: "account",
    question: "Do I need an account?",
    answer: "No account needed. You can start mentioning things right away.",
  },
  {
    id: "age",
    question: "Who is it for?",
    answer: "Mentioned is for adults 18 and over.",
  },
  {
    id: "crisis",
    question: "What if I am in a crisis?",
    answer: (
      <>
        In a crisis, call Tele-MANAS <a href="tel:14416">14416</a> or emergency <a href="tel:112">112</a>.
      </>
    ),
  },
];

/*
  Device 5: Giant "Things you might ask" (~130px at 1440) on the left with Mom
  asleep in an armchair (~340px) underneath; on the right, soft blush rounded
  pills (one square corner, no black outline, 20px text) with first question open
  by default as Mom's chat bubble beside her MomAvatar.
*/
export function HomeFaq() {
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set(["what-it-does"]));

  const toggle = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="home-band home-band-paper home-faq" aria-labelledby="home-faq-heading">
      <div className="home-band-bg" aria-hidden="true" />
      <div className="home-band-inner home-faq-grid">
        <div className="home-faq-left">
          <h2 id="home-faq-heading" className="home-faq-heading">
            Things you might ask
          </h2>
          <div className="home-faq-art">
            <FaqMomArmchairDrawing />
          </div>
        </div>

        <ul className="home-faq-list">
          {FAQ_ITEMS.map((item) => {
            const isOpen = openIds.has(item.id);
            const panelId = `home-faq-answer-${item.id}`;
            return (
              <li key={item.id} className={isOpen ? "home-faq-item is-open" : "home-faq-item"}>
                <button
                  type="button"
                  className="home-faq-pill"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggle(item.id)}
                >
                  <span className="home-faq-q">{item.question}</span>
                  <span className="home-faq-sign" aria-hidden="true">
                    {isOpen ? "−" : "+"}
                  </span>
                </button>
                {isOpen ? (
                  <div id={panelId} className="home-faq-answer">
                    <span className="home-faq-avatar">
                      <MomAvatar size="sm" />
                    </span>
                    <div className="home-faq-bubble">
                      <p>{item.answer}</p>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
