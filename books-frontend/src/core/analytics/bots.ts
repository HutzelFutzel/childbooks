/**
 * Is this request a bot rather than a person?
 *
 * Shared by blog readership stats and the tracked-link click counter. Link
 * previews matter most for the latter: TikTok, Instagram, WhatsApp, Slack and
 * iMessage fetch every pasted link once to build a preview card, and counting
 * those would inflate a link's clicks the moment it's shared.
 *
 * Deliberately NOT matched: in-app browsers (Instagram, TikTok/`musical_ly`,
 * Facebook's `FBAN`), whose user agents are real people tapping the link.
 *
 * No user agent, or a very short one, is treated as a bot: browsers always send
 * one, and HTTP libraries that send nothing aren't visitors.
 *
 * Pure: no Node or browser APIs.
 */
export const BOT_USER_AGENT_RE =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link|whatsapp|telegrambot|discordbot|preview|monitor|curl\/|wget|python-requests|headless|lighthouse|pingdom|uptimerobot|node-fetch|axios|go-http|okhttp|apache-httpclient|scrapy|semrush|ahrefs|mj12|dotbot|petalbot|gptbot|ccbot|claudebot|google-inspectiontool|mastodon|iframely|vkshare|skypeuripreview/i;

export function isBot(ua: string | null | undefined): boolean {
  return !ua || ua.length < 8 || BOT_USER_AGENT_RE.test(ua);
}
