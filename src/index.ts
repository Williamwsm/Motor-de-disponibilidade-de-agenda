import { db } from "./db";
import { createApp } from "./http/app";

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: createApp({ db }).fetch,
};
