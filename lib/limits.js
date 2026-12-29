'use strict';
const { rateLimit } = require('express-rate-limit');

function makeLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      // Tell the client how long to wait, so the page can count down instead of showing a fixed time.
      const reset = req.rateLimit && req.rateLimit.resetTime;
      const retryAfter = reset ? Math.max(1, Math.ceil((reset.getTime() - Date.now()) / 1000)) : Math.ceil(windowMs / 1000);
      res.set('Retry-After', String(retryAfter));
      res.status(429).json({ error: message || 'Too many requests. Please slow down and try again later.', retryAfter });
    }
  });
}

const MINUTE = 60 * 1000;

// Sign-in and Google sign-in share the same 5-minute lockout and text.
const SIGN_IN = { windowMs: 5 * MINUTE, limit: 30, message: 'Too many sign-in attempts. Please wait 5 minutes and try again.' };

const limiters = {
  login: makeLimiter(SIGN_IN),
  register: makeLimiter({ windowMs: 5 * MINUTE, limit: 20, message: 'Too many registration attempts. Please wait 5 minutes and try again.' }),
  captcha: makeLimiter({ windowMs: 10 * MINUTE, limit: 80, message: 'Too many captcha requests. Please slow down.' }),
  coupon: makeLimiter({ windowMs: MINUTE, limit: 30, message: 'Too many coupon attempts. Please wait a minute.' }),
  deposit: makeLimiter({ windowMs: 60 * MINUTE, limit: 15, message: 'Too many deposit submissions. Please contact support.' }),
  contact: makeLimiter({ windowMs: 60 * MINUTE, limit: 10, message: 'Too many messages sent. Please try again later.' }),
  google: makeLimiter(SIGN_IN),
  forgot: makeLimiter({ windowMs: MINUTE, limit: 5, message: 'Too many password recovery attempts. Please wait a minute and try again.' })
};

module.exports = { makeLimiter, limiters };
