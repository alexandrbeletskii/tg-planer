// Only requested after the user opts into on-device recognition.
let ready;
export async function prepare() {
  if (!ready)
    ready = (async () => {
      if (!window.Vosk)
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "vosk.js";
          script.onload = resolve;
          script.onerror = reject;
          document.head.append(script);
        });
      let timer;
      try {
        return await Promise.race([
          window.Vosk.createModel(
            new URL("ru-022.tar.gz", location.href).href,
            -1,
          ),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(Error("Не загрузилась модель")),
              120000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    })().catch((err) => {
      ready = null;
      throw err;
    });
  return ready;
}
export async function transcribe(bytes) {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const sound = await ctx.decodeAudioData(bytes);
  if (sound.duration > 32) throw Error("Запишите до 30 секунд");
  const model = await prepare();
  const recognizer = new model.KaldiRecognizer(16000);
  const samples = sound.getChannelData(0);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(null), 45000);
    let finished = false,
      ending = false,
      offset = 0;
    const words = [];
    function finish(text) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      recognizer.remove();
      if (text) resolve(text);
      else reject(Error("Не удалось разобрать речь"));
    }
    function next() {
      if (finished) return;
      if (offset >= samples.length) {
        ending = true;
        recognizer.retrieveFinalResult();
        return;
      }
      const chunk = samples.subarray(offset, offset + 16000);
      offset += chunk.length;
      recognizer.acceptWaveformFloat(chunk, 16000);
    }
    recognizer.on("error", () => finish(null));
    recognizer.on("result", (msg) => {
      if (msg.result.text) words.push(msg.result.text);
      if (ending) finish(words.join(" ").trim());
      else next();
    });
    recognizer.on("partialresult", next);
    next();
  });
}
