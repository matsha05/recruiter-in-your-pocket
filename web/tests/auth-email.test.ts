import { cadenceEnabled } from "../lib/launch/flags";
import { AuthEmailDeliveryError, sendAuthOtpEmail } from "../lib/auth/otpEmail";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function adminReturning(otp: string, error: { message: string } | null = null) {
  return {
    auth: {
      admin: {
        async generateLink() {
          return { data: { properties: { email_otp: otp } }, error };
        },
      },
    },
  };
}

async function expectCode(promise: Promise<unknown>, code: AuthEmailDeliveryError["code"]) {
  try {
    await promise;
  } catch (error) {
    assert(error instanceof AuthEmailDeliveryError, "failure uses the stable auth email error type");
    assert(error.code === code, `expected ${code}, received ${error.code}`);
    return;
  }
  throw new Error(`expected ${code} failure`);
}

async function main() {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init });
    return new Response(JSON.stringify({ id: "email_test" }), { status: 200 });
  };

  await sendAuthOtpEmail(adminReturning("12345678"), "  Person+Test@Example.com ", {
    fetchImpl: fetchImpl as typeof fetch,
    resendApiKey: "re_test_only",
    from: "RIYP Test <test@example.com>",
  });

  assert(requests.length === 1, "one transactional email is sent");
  assert(requests[0].url === "https://api.resend.com/emails", "email is sent to Resend's HTTPS endpoint");
  const headers = new Headers(requests[0].init?.headers);
  assert(headers.get("authorization") === "Bearer re_test_only", "provider call is authenticated server-side");
  assert(Boolean(headers.get("idempotency-key")), "duplicate provider sends are idempotent");

  const body = JSON.parse(String(requests[0].init?.body));
  assert(body.to[0] === "person+test@example.com", "recipient is normalized");
  assert(body.subject === "12345678 is your sign-in code", "subject leads with the code");
  assert(body.text.includes("12345678"), "plain text contains the code");
  assert(body.html.includes("1234<span"), "HTML groups the code for reading; the input strips the gap on paste");
  assert(body.reply_to === "support@recruiterinyourpocket.com", "replies reach support, not the no-reply sender");
  assert(body.html.includes("Sign-in code 12345678"), "HTML labels the whole code for screen readers");
  for (const copy of [body.text, body.html]) {
    assert(copy.includes("You can paste all eight digits"), "email tells the reader how to enter the code");
    assert(copy.includes("You can ignore this email.") && copy.includes("never ask you to share your code"), "unexpected mail has a safe next step");
    assert(!copy.includes("No one gets in"), "email avoids guarantees about other sign-in methods");
  }
  assert(body.html.includes("font-family:Georgia"), "email heading has a dependable serif fallback");
  assert(!/<img|https?:|@import/i.test(body.html), "the code works with remote assets blocked");
  if (cadenceEnabled) {
    for (const color of ["#FAFBF7", "#102C26", "#465F55", "#CFDAD2", "#E5ECE6", "#C8D9CF"]) {
      assert(body.html.includes(color), `Cadence email uses ${color}`);
    }
    assert(body.html.includes("prefers-color-scheme: dark"), "the fallback text also has a dark presentation");
    assert(body.html.includes(">Recruiter in Your Pocket</p>"), "the name stays together when images are blocked");
    assert(body.html.includes("border-radius:8px"), "a code is a value, not a button");
    assert(!body.html.includes("#1f5a46"), "the earlier pen color is absent");
  } else {
    assert(body.html.includes("#f4f4f1"), "email uses the ground color");
    assert(body.html.includes("#111513"), "email uses ink");
    assert(body.html.includes("border-radius:999px"), "email code uses the dark pill treatment");
    assert(body.html.includes("#1f5a46"), "email uses the pen color");
  }
  assert(!body.html.toLowerCase().includes("#ffe14d"), "yellow stays reserved for the Critical Miss, not email decoration");
  assert(!body.html.toLowerCase().includes("#c8ff2e"), "email does not drift to the old lime");
  assert(!body.text.includes("http"), "plain text does not silently fall back to a link");
  assert(!body.html.includes("ConfirmationURL"), "HTML does not rely on a hosted template token");

  await expectCode(
    sendAuthOtpEmail(adminReturning("12345678"), "person@example.com", {
      fetchImpl: fetchImpl as typeof fetch,
      resendApiKey: "",
    }),
    "email_configuration"
  );
  await expectCode(
    sendAuthOtpEmail(adminReturning("not-a-code"), "person@example.com", {
      fetchImpl: fetchImpl as typeof fetch,
      resendApiKey: "re_test_only",
    }),
    "auth_provider"
  );
  await expectCode(
    sendAuthOtpEmail(adminReturning("12345678"), "person@example.com", {
      fetchImpl: (async () => new Response("provider down", { status: 503 })) as typeof fetch,
      resendApiKey: "re_test_only",
    }),
    "email_delivery"
  );

  console.log("✅ PASS: auth email is an exact, Supabase-verifiable 8-digit code and fails closed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
