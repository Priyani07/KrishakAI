export async function askVoiceAssistant({ transcript, language = "en" }) {
  const response = await fetch("/api/voice-assistant", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ transcript, language }),
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      payload.error || "Unable to reach the voice AI service.",
    );
  }

  if (
    typeof payload.reply !== "string" ||
    !payload.reply.trim()
  ) {
    throw new Error("The voice AI returned an unexpected response.");
  }

  return payload;
}