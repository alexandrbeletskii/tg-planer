window.Telegram = {
  WebApp: {
    ready() {},
    expand() {},
    Serverless: {
      async call(name, input, cb) {
        try {
          const id = new URLSearchParams(location.search).get("demo") || "1";
          const res = await fetch("/test/" + id, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          });
          const data = await res.json();
          if (!res.ok) return cb(data);
          cb(null, data);
        } catch (err) {
          cb(err);
        }
      },
    },
  },
};
