import { FlaskConical, X } from "lucide-react";

interface DemoNoticeProps {
  onDismiss: () => void;
}

export function DemoNotice({ onDismiss }: DemoNoticeProps) {
  return (
    <div className="demo-notice" role="note">
      <span className="demo-notice__icon"><FlaskConical size={15} /></span>
      <p><strong>Demonstration workspace</strong><span> All figures and area markers are illustrative, not live community data.</span></p>
      <button className="icon-button demo-notice__close" onClick={onDismiss} aria-label="Dismiss demo notice">
        <X size={16} />
      </button>
    </div>
  );
}
