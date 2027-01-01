// Which subscription to notices is of this browser. A session lasts 7 days, and the next one has to know which phone it silences when it is closed.

/** As long as a browser keeps one. Only the access reads it, and it opens nothing. */
export const deviceCookie = (id: string, seconds = 34_560_000) => `cc_device=${id}; Path=/api/auth; Max-Age=${seconds}; HttpOnly; SameSite=Strict${process.env.APP_URL?.startsWith('https:') ? '; Secure' : ''}`;
export const deviceOf = (headers: Headers) => headers.get('cookie')?.match(/(?:^|; )cc_device=([\da-f-]{36})(?:;|$)/)?.[1];
