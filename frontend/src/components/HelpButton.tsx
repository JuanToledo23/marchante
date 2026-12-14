import { helpLink, useSupportNumber } from "../lib/setup";

/**
 * "Ayuda" (SPEC 10 section 6): opens WhatsApp with the support number and a
 * message naming the step and the stall. Hidden when SUPPORT_WHATSAPP_E164 is
 * not set.
 */
export default function HelpButton({ step, stallName }: { step: string; stallName?: string | null }) {
  return <HelpLink number={useSupportNumber()} step={step} stallName={stallName} />;
}

export function HelpLink({ number, step, stallName }: { number: string | null; step: string; stallName?: string | null }) {
  const href = helpLink(number, step, stallName);
  if (!href) return null;
  return (
    <a className="secondary button-link help-button" href={href} target="_blank" rel="noopener noreferrer">
      Ayuda
    </a>
  );
}
