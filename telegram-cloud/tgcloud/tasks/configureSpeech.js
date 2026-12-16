// Operator-only task. No handler, schedule or endpoint enqueues it.
import { kv } from "sdk";
export default async function configureSpeech(input) {
  if (input.remove === true) await kv.delete("speech:deepgram");
  else {
    if (
      typeof input.key !== "string" ||
      !/^[a-zA-Z0-9_-]{20,180}$/.test(input.key)
    )
      throw Error("Invalid key format");
    await kv.set("speech:deepgram", input.key);
  }
}
