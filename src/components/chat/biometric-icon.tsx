import { FingerprintPattern, ScanEye, ScanFace, ShieldCheck } from "lucide-react";
import type { BiometricKind } from "@/lib/biometric-approval";

/** The icon for whatever this phone uses: fingerprint, face or iris. */
export function BiometricIcon({ kind, className }: { kind: BiometricKind; className?: string }) {
  const Icon =
    kind === "face"
      ? ScanFace
      : kind === "fingerprint"
        ? FingerprintPattern
        : kind === "iris"
          ? ScanEye
          : ShieldCheck;
  return <Icon aria-hidden className={className} />;
}
