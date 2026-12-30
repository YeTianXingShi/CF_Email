const OTP_KEYWORD_PATTERNS: RegExp[] = [
  // Chinese verification code patterns: 验证码：123456, 校验码为 123456, 动态密码 [AB1234]
  /(?:验证码|校验码|动态码|安全码|确认码|登录码|注册码|一次性密码|口令|激活码)[^\n\r0-9A-Za-z]{0,16}(?:为|是|[:：])?\s*[\[\(【「"']?([0-9]{4,8}|[A-Z0-9]{6,8})[\]\)】」"']?/i,
  // Code before Chinese keyword: 123456 是您的验证码
  /\b([0-9]{4,8})\b\s*(?:是|为)?\s*(?:您|你)?(?:的)?(?:验证码|校验码|动态码|安全码|一次性密码)/i,
  // English verification code patterns: verification code is 123456, OTP: 123456
  /(?:verification\s*code|security\s*code|login\s*code|confirmation\s*code|one[- ]time\s*(?:pass(?:word|code)|code)|passcode|auth(?:entication)?\s*code|2fa\s*code|otp)\s*(?:is|:|=|-|\n|\r\n|\s){1,20}[\[\("']?([0-9]{4,8}|[A-Z0-9]{6,8})[\]\)"']?/i,
  // English reverse pattern: 123456 is your verification code
  /\b([0-9]{4,8})\b\s+is\s+your\s+(?:[\w-]+\s+){0,2}(?:code|otp|passcode|pin)\b/i,
  // Generic "code: 123456" or "code is 123456"
  /\bcode\s*(?:is|:)\s*[\[\("']?([0-9]{4,8})[\]\)"']?/i,
];

const STANDALONE_6_DIGIT = /(?:^|\n)\s*([0-9]{6})\s*(?:\n|$)/;

function isPlausibleOtp(candidate: string): boolean {
  const value = candidate.trim();
  if (value.length < 4 || value.length > 8) return false;
  // Must contain at least one digit (avoids matching plain English words like "VERIFY")
  if (!/\d/.test(value)) return false;
  // Avoid matching common calendar years as 4-digit codes
  if (/^(19|20)\d{2}$/.test(value)) return false;
  // Avoid matching all-identical zeros like 000000
  if (/^0+$/.test(value)) return false;
  return true;
}

/**
 * Extracts a verification / OTP code from an email's subject and body text.
 */
export function extractOtpCode(subject: string, textBody: string): string | null {
  const combined = `${subject || ""}\n${textBody || ""}`;
  if (!combined.trim()) return null;

  // Check subject first with keyword patterns (highest signal)
  for (const source of [subject || "", textBody || "", combined]) {
    if (!source) continue;
    for (const pattern of OTP_KEYWORD_PATTERNS) {
      const match = source.match(pattern);
      if (match?.[1] && isPlausibleOtp(match[1])) {
        return match[1].trim();
      }
    }
  }

  // Fallback: standalone 6-digit number on its own line when email mentions code/login/verify
  const hasAuthHint =
    /(?:verify|verification|code|otp|sign\s*in|log\s*in|验证|登录|注册|安全)/i.test(combined);
  if (hasAuthHint) {
    const standalone = (textBody || "").match(STANDALONE_6_DIGIT);
    if (standalone?.[1] && isPlausibleOtp(standalone[1])) {
      return standalone[1].trim();
    }
  }

  return null;
}
