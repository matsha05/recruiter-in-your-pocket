import "server-only";

import { createHash } from "node:crypto";
import { cadenceEnabled } from "../launch/flags";
import { SUPPORT_EMAIL_ADDRESS } from "../support/inboundEmail";

const RESEND_EMAIL_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "Recruiter in Your Pocket <noreply@recruiterinyourpocket.com>";
// The code leads the subject so it shows in phone notifications and inbox
// previews, and each send starts its own thread instead of hiding under the last.
function subjectFor(otp: string) {
  return `${otp} is your sign-in code`;
}

type GenerateLinkResult = {
  data?: {
    properties?: {
      email_otp?: string | null;
    } | null;
  } | null;
  error?: { message?: string } | null;
};

type SupabaseAuthAdmin = {
  auth: {
    admin: {
      generateLink(input: {
        type: "magiclink";
        email: string;
      }): Promise<GenerateLinkResult>;
    };
  };
};

export class AuthEmailDeliveryError extends Error {
  readonly code: "auth_provider" | "email_configuration" | "email_delivery";

  constructor(code: AuthEmailDeliveryError["code"]) {
    super(code);
    this.name = "AuthEmailDeliveryError";
    this.code = code;
  }
}

// Email must work without external fonts, images or an embedded stylesheet.
// Keep all eight digits together in the text, even when a client strips CSS.
const emailTheme = cadenceEnabled
  ? { paper: "#FAFBF7", ink: "#102C26", secondary: "#465F55", rule: "#CFDAD2", radius: "8px" }
  : { paper: "#f4f4f1", ink: "#111513", secondary: "#5a605c", rule: "#dfe0dc", radius: "999px" };

const brandName = cadenceEnabled
  ? "Recruiter in Your Pocket"
  : `Recruiter <span style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-weight:400;letter-spacing:0;color:#1f5a46;">in</span> Your Pocket`;

const darkEmail = cadenceEnabled ? `
    <meta name="color-scheme" content="light dark">
    <style>
      @media (prefers-color-scheme: dark) {
        .paper, .sheet { background:#102C26 !important; border-color:#82998D !important; }
        .name, .heading { color:#FAFBF7 !important; }
        .note { color:#C8D9CF !important; }
        .digits { background:#E5ECE6 !important; color:#102C26 !important; }
      }
    </style>` : "";

function htmlEmail(otp: string) {
  const { paper, ink, secondary, rule, radius } = emailTheme;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">${darkEmail}
    <title>${subjectFor(otp)}</title>
  </head>
  <body class="paper" style="margin:0;background:${paper};color:${ink};font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your sign-in code is ${otp}. It works once.</div>
    <table role="presentation" class="paper" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${paper};">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" class="sheet" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;border:1px solid ${rule};background:#ffffff;">
            <tr>
              <td style="padding:28px 24px 16px;">
                <p class="name" style="margin:0;color:${ink};font-size:18px;font-weight:700;line-height:1.2;letter-spacing:-0.4px;">${brandName}</p>
                <h1 class="heading" style="margin:28px 0 0;color:${ink};font-family:Georgia,'Times New Roman',serif;font-size:30px;font-weight:400;line-height:1.15;letter-spacing:-0.6px;">Your sign-in code</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:0 24px 24px;">
                <div class="digits" aria-label="Sign-in code ${otp}" style="display:inline-block;background:${ink};color:#ffffff;border-radius:${radius};font-family:Arial,Helvetica,sans-serif;font-size:30px;font-weight:600;letter-spacing:3px;line-height:1.2;padding:14px 18px;">${otp.slice(0, 4)}<span style="margin-left:12px;">${otp.slice(4)}</span></div>
                <p class="note" style="margin:16px 0 0;color:${secondary};font-size:16px;line-height:1.5;">You can paste all eight digits to sign in. The code works once and expires soon.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:0 24px 28px;">
                <p class="note" style="margin:0;padding-top:18px;border-top:1px solid ${rule};color:${secondary};font-size:14px;line-height:1.5;">Didn&rsquo;t ask for a code? You can ignore this email. We&rsquo;ll never ask you to share your code.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function textEmail(otp: string) {
  return [
    "Recruiter in Your Pocket",
    "",
    `Your sign-in code is ${otp}`,
    "",
    "You can paste all eight digits to sign in. The code works once and expires soon.",
    "",
    "Didn’t ask for a code? You can ignore this email. We’ll never ask you to share your code.",
  ].join("\n");
}

export async function sendAuthOtpEmail(
  admin: SupabaseAuthAdmin,
  email: string,
  options: {
    fetchImpl?: typeof fetch;
    resendApiKey?: string;
    from?: string;
  } = {}
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const resendApiKey = options.resendApiKey ?? process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    throw new AuthEmailDeliveryError("email_configuration");
  }

  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: normalizedEmail,
  });
  const otp = data?.properties?.email_otp || "";

  if (error || !/^\d{8}$/.test(otp)) {
    throw new AuthEmailDeliveryError("auth_provider");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(RESEND_EMAIL_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": createHash("sha256")
          .update(`riyp-auth:${normalizedEmail}:${otp}`)
          .digest("hex"),
      },
      body: JSON.stringify({
        from: options.from ?? process.env.RIYP_AUTH_EMAIL_FROM ?? DEFAULT_FROM,
        to: [normalizedEmail],
        // Replies reach a person instead of the no-reply sender.
        reply_to: SUPPORT_EMAIL_ADDRESS,
        subject: subjectFor(otp),
        html: htmlEmail(otp),
        text: textEmail(otp),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AuthEmailDeliveryError("email_delivery");
  }

  if (!response.ok) {
    throw new AuthEmailDeliveryError("email_delivery");
  }
}
