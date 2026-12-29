/*
 * Peace✘ - Discord Bot
 * Developed by Smith.Code
 */
function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function styleColor(user) {
  const palette = ['#faa61a', '#45ddc0', '#5965f3', '#8a63d2', '#0e48e4', '#3ba55d', '#eb459e', '#f9455a'];
  const str = user?.id || user?.username || 'x';
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

function authorColor(message) {
  const hex = message?.member?.displayHexColor;
  if (hex && hex !== '#000000') return hex;
  return styleColor(message?.author);
}

function avatarFor(user) {
  return user?.displayAvatarURL?.({ extension: 'png', size: 64 }) || 'https://cdn.discordapp.com/embed/avatars/0.png';
}

function formatDiscordTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const date = d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${date} ${time}`;
}

function formatContent(content, message) {
  if (!content) return '';
  const guild = message?.guild;

  // Replace Discord mentions & URLs safely after escaping HTML.
  let out = escapeHtml(content);

  // User mentions: <@123> or <@!123>
  out = out.replace(/&lt;@!?(\d+)&gt;/g, (_, id) => {
    const u = message?.mentions?.users?.get?.(id) || guild?.members?.cache?.get?.(id)?.user;
    const label = u ? (guild?.members?.cache?.get?.(id)?.displayName || u.username) : id;
    return `<span class="mention">@${escapeHtml(label)}</span>`;
  });

  // Role mentions: <@&123>
  out = out.replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => {
    const role = message?.mentions?.roles?.get?.(id) || guild?.roles?.cache?.get?.(id);
    const label = role?.name || id;
    const hex = role?.hexColor && role.hexColor !== '#000000' ? role.hexColor : null;
    if (hex) {
      return `<span class="mention role-mention" style="color:${hex};background:${hex}22;">@${escapeHtml(label)}</span>`;
    }
    return `<span class="mention">@${escapeHtml(label)}</span>`;
  });

  // Channel mentions: <#123>
  out = out.replace(/&lt;#(\d+)&gt;/g, (_, id) => {
    const ch = message?.mentions?.channels?.get?.(id) || guild?.channels?.cache?.get?.(id);
    const label = ch?.name || id;
    return `<span class="mention">#${escapeHtml(label)}</span>`;
  });

  // Code blocks & inline code
  out = out.replace(/```(?:\w+\n)?([\s\S]*?)```/g, (_, code) => `<pre class="codeblock"><code>${code}</code></pre>`);
  out = out.replace(/`([^`]+)`/g, (_, code) => `<code class="inline-code">${code}</code>`);

  // Bold & italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  // Clickable URLs
  out = out.replace(/(https?:\/\/[^\s<]+)/g, (m) => `<a class="msg-link" href="${m}" target="_blank" rel="noopener">${m}</a>`);

  return out;
}

function renderEmbed(embed, message) {
  const color = embed.hexColor || (typeof embed.color === 'number' ? `#${embed.color.toString(16).padStart(6, '0')}` : '#5865f2');
  const pieces = [];
  if (embed.author?.name) {
    pieces.push(`<div class="embed-author">${escapeHtml(embed.author.name)}</div>`);
  }
  if (embed.title) {
    pieces.push(
      embed.url
        ? `<div class="embed-title"><a href="${escapeHtml(embed.url)}" target="_blank" rel="noopener">${escapeHtml(embed.title)}</a></div>`
        : `<div class="embed-title">${escapeHtml(embed.title)}</div>`
    );
  }
  if (embed.description) {
    pieces.push(`<div class="embed-desc">${formatContent(embed.description, message)}</div>`);
  }
  if (Array.isArray(embed.fields) && embed.fields.length) {
    pieces.push(
      `<div class="embed-fields">${embed.fields
        .map(
          (f) =>
            `<div class="embed-field${f.inline ? ' inline' : ''}"><div class="embed-field-name">${escapeHtml(f.name)}</div><div class="embed-field-val">${formatContent(f.value, message)}</div></div>`
        )
        .join('')}</div>`
    );
  }
  if (embed.image?.url) {
    pieces.push(`<img class="embed-image" src="${escapeHtml(embed.image.url)}" alt="" />`);
  }
  if (embed.footer?.text) {
    pieces.push(`<div class="embed-footer">${escapeHtml(embed.footer.text)}</div>`);
  }
  if (!pieces.length) return '';
  return `<div class="embed" style="border-left-color:${escapeHtml(color)}">${pieces.join('')}</div>`;
}

function messageBlock(client, message) {
  if (message.system) return '';
  const author = message.author;
  if (!author) return '';
  if (author.bot && author.id === client?.user?.id && !message.content && !message.embeds?.length && !message.attachments?.size) {
    return '';
  }

  const timestamp = formatDiscordTime(message.createdTimestamp);
  const editedTag = message.editedTimestamp ? '<span class="msg-edited">(edited)</span>' : '';
  const botBadge = author.bot ? '<span class="bot-badge">APP</span>' : '';
  const displayName = message.member?.displayName || author.globalName || author.username || 'Unknown';

  const parts = [];
  if (message.content) {
    parts.push(`<div class="msg-body">${formatContent(message.content, message)} ${editedTag}</div>`);
  } else if (editedTag) {
    parts.push(`<div class="msg-body">${editedTag}</div>`);
  }

  for (const embed of message.embeds || []) {
    const rendered = renderEmbed(embed, message);
    if (rendered) parts.push(rendered);
  }

  for (const att of message.attachments?.values?.() || []) {
    const isImg = /\.(png|jpe?g|gif|webp)(\?|$)/i.test(att.url || att.name || '') || String(att.contentType || '').startsWith('image/');
    if (isImg) {
      parts.push(`<div class="msg-att-img"><a href="${escapeHtml(att.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(att.url)}" alt="${escapeHtml(att.name)}" /></a></div>`);
    } else {
      parts.push(`<div class="msg-attachment"><a href="${escapeHtml(att.url)}" target="_blank" rel="noopener">📎 ${escapeHtml(att.name)}</a></div>`);
    }
  }

  if (!parts.length) return '';

  return `<div class="msg">
  <img class="msg-avatar" src="${avatarFor(author)}" alt="" />
  <div class="msg-content">
    <div class="msg-meta">
      <span class="msg-author" style="color:${authorColor(message)}">${escapeHtml(displayName)}</span>${botBadge}<span class="msg-time">${timestamp}</span>
    </div>
    ${parts.join('')}
  </div>
</div>\n`;
}

function header({ title, guildName, guildIcon, channelName }) {
  const iconHtml = guildIcon
    ? `<img class="guild-icon" src="${escapeHtml(guildIcon)}" alt="" />`
    : `<div class="guild-icon guild-icon-fallback">${escapeHtml((guildName || 'P').slice(0, 1).toUpperCase())}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    font-family: "gg sans", "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif;
    background: #313338;
    color: #dbdee1;
    margin: 0;
    padding: 0;
    font-size: 15px;
    line-height: 1.375;
  }
  .guild-header {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 20px 24px 16px;
    border-bottom: 1px solid #3f4147;
    background: #2b2d31;
  }
  .guild-icon {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    object-fit: cover;
    flex-shrink: 0;
  }
  .guild-icon-fallback {
    display: grid;
    place-items: center;
    background: #5865f2;
    color: #fff;
    font-weight: 700;
    font-size: 20px;
  }
  .guild-title { font-size: 20px; font-weight: 700; color: #f2f3f5; margin: 0; }
  .channel-sub { font-size: 13px; color: #b5bac1; margin-top: 2px; }
  .channel-sub-desc { font-size: 12px; color: #949ba4; margin-top: 2px; }
  .messages { padding: 16px 24px 36px; }
  .msg { display: flex; padding: 6px 0; border-radius: 4px; }
  .msg:hover { background: rgba(4, 4, 5, 0.07); }
  .msg-avatar { width: 40px; height: 40px; border-radius: 50%; margin-right: 16px; flex-shrink: 0; object-fit: cover; }
  .msg-content { flex: 1; min-width: 0; }
  .msg-meta { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; flex-wrap: wrap; }
  .msg-author { font-weight: 600; font-size: 15px; }
  .bot-badge {
    background: #5865f2;
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    letter-spacing: 0.02em;
  }
  .msg-time { color: #949ba4; font-size: 12px; margin-left: 2px; }
  .msg-edited { color: #949ba4; font-size: 11px; margin-left: 4px; }
  .msg-body { white-space: pre-wrap; word-wrap: break-word; color: #dbdee1; }
  .mention {
    background: rgba(88, 101, 242, 0.3);
    color: #c9cdfb;
    padding: 0 3px;
    border-radius: 3px;
    font-weight: 500;
  }
  .msg-link { color: #00a8fc; text-decoration: none; }
  .msg-link:hover { text-decoration: underline; }
  .inline-code {
    background: #2b2d31;
    border: 1px solid #1e1f22;
    padding: 1px 4px;
    border-radius: 3px;
    font-family: Consolas, monospace;
    font-size: 13px;
  }
  .codeblock {
    background: #2b2d31;
    border: 1px solid #1e1f22;
    padding: 10px;
    border-radius: 4px;
    margin: 6px 0;
    overflow-x: auto;
    font-family: Consolas, monospace;
    font-size: 13px;
  }
  .embed {
    margin-top: 6px;
    max-width: 520px;
    background: #2b2d31;
    border-left: 4px solid #5865f2;
    border-radius: 4px;
    padding: 10px 14px;
  }
  .embed-author { font-size: 12px; font-weight: 600; color: #f2f3f5; margin-bottom: 4px; }
  .embed-title { font-size: 14px; font-weight: 700; color: #f2f3f5; margin-bottom: 4px; }
  .embed-title a { color: #00a8fc; text-decoration: none; }
  .embed-desc { font-size: 13.5px; color: #dbdee1; white-space: pre-wrap; }
  .embed-fields { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .embed-field { width: 100%; }
  .embed-field.inline { width: calc(33% - 6px); min-width: 120px; }
  .embed-field-name { font-size: 12px; font-weight: 700; color: #f2f3f5; margin-bottom: 2px; }
  .embed-field-val { font-size: 13px; color: #dbdee1; }
  .embed-image { max-width: 100%; max-height: 280px; border-radius: 4px; margin-top: 8px; }
  .embed-footer { font-size: 11px; color: #949ba4; margin-top: 8px; }
  .msg-att-img img { max-width: 380px; max-height: 280px; border-radius: 6px; margin-top: 6px; }
  .msg-attachment {
    display: inline-block;
    margin-top: 6px;
    padding: 8px 12px;
    background: #2b2d31;
    border: 1px solid #3f4147;
    border-radius: 6px;
  }
  .msg-attachment a { color: #00a8fc; text-decoration: none; font-size: 13.5px; }
</style>
</head>
<body>
<header class="guild-header">
  ${iconHtml}
  <div>
    <div class="guild-title">${escapeHtml(guildName || 'Discord Server')}</div>
    <div class="channel-sub">#${escapeHtml(channelName || 'ticket')}</div>
    <div class="channel-sub-desc">This is the start of #${escapeHtml(channelName || 'ticket')} channel.</div>
  </div>
</header>
<main class="messages">
`;
}

async function fetchAllMessages(channel, maxMessages = 500) {
  const collected = [];
  let before;
  while (collected.length < maxMessages) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch || batch.size === 0) break;
    const arr = [...batch.values()];
    collected.push(...arr);
    if (arr.length < 100) break;
    before = arr[arr.length - 1].id;
  }
  return collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

async function generateTranscript(client, channel) {
  const messages = await fetchAllMessages(channel, 500);
  const guild = channel?.guild;
  const guildName = guild?.name || 'Peace✘ Support';
  const guildIcon = guild?.iconURL?.({ extension: 'png', size: 128 }) || null;
  const channelName = channel?.name || 'ticket';

  const title = `${guildName} — #${channelName}`;
  const body = messages.map((m) => messageBlock(client, m)).join('');
  const footer = `</main>\n</body>\n</html>`;
  return header({ title, guildName, guildIcon, channelName }) + body + footer;
}

module.exports = { generateTranscript, formatContent };
