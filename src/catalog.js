const text = (description, maxLength) => ({ type: 'string', description, maxLength });
const integer = (description, maximum) => ({ type: 'integer', minimum: 0, maximum, description });
const query = text('Empty for recent mail, keywords, or a from:, to: or subject: filter.', 256);
const ref = text('Copy the reference returned by findMail.', 32);
const offset = integer('Start at a previous nextOffset. Default 0.', Number.MAX_SAFE_INTEGER);
const unreadOnly = { type: 'boolean' };
const size = (maximum, description) => ({ type: 'integer', minimum: 1, maximum, description });

function define(name, backend, description, properties, required) {
  const inputSchema = { type: 'object', additionalProperties: false, properties, required };
  return { backend, schema: { name, description, inputSchema } };
}

export const tools = [
  define('findMail', 'searchMessages', 'Find message headers, newest first.', {
    query, unreadOnly, offset, limit: size(8, 'Headers per page. Default 3.'),
  }, []),
  define('countMail', 'searchMessages', 'Count matching messages in one call.', { query, unreadOnly }, []),
  define('readReplyContext', 'getMessage', 'Read a plain-text excerpt. Continue with nextOffset.', {
    ref, offset, length: size(3200, 'Characters per page. Default 1200.'),
  }, ['ref']),
  define('findInMessage', 'getMessage', 'Locate a literal phrase and read its surrounding text.', {
    ref, phrase: { ...text('Literal phrase, case-insensitive.', 120), minLength: 1 }, offset,
  }, ['ref', 'phrase']),
  define('draftReply', 'replyToMessage', 'Open a plain-text reply for review in Thunderbird.', {
    ref, body: { ...text('Your reply text.', 32768), minLength: 1 }, replyAll: { type: 'boolean' },
  }, ['ref', 'body']),
];

const refs = { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true, items: ref };
const fields = ['from', 'to', 'cc', 'subject', 'date'];
tools.push(
  define('draftNewMail', 'sendMail', 'Open a new plain-text message for review.', {
    to: { ...text('Recipient address.', 512), minLength: 1 },
    subject: { ...text('Subject.', 512), minLength: 1 },
    body: { ...text('Message text.', 32768), minLength: 1 },
  }, ['to', 'subject', 'body']),
  define('listFolders', 'listFolders', 'List folders and references for moveMessages.', { offset }, []),
  define('getMessageDetails', 'getMessage', 'Return selected headers for one message.', {
    ref, fields: { type: 'array', minItems: 1, maxItems: 5, uniqueItems: true, items: { type: 'string', enum: fields } },
  }, ['ref', 'fields']),
  define('searchMailBodies', 'searchMessages', 'Search the Thunderbird full-text index. Returns short headers.', {
    phrase: { ...text('Search text.', 256), minLength: 1 }, offset, limit: size(8, 'Headers per page. Default 3.'),
  }, ['phrase']),
  define('listAttachments', 'getMessage', 'List attachment names, MIME types and sizes.', { ref, offset }, ['ref']),
  define('setReadState', 'updateMessage', 'Mark selected messages read or unread.', { refs, read: { type: 'boolean' } }, ['refs', 'read']),
  define('moveMessages', 'updateMessage', 'Request moves to a folder from listFolders.', {
    refs, folder: text('Destination folder reference.', 32),
  }, ['refs', 'folder']),
);

export function valid(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (!schema.required.every(key => Object.hasOwn(args, key))) return false;
  return Object.entries(args).every(([key, value]) => {
    if (!Object.hasOwn(schema.properties, key)) return false;
    const field = schema.properties[key];
    if (field.type === 'array') {
      return Array.isArray(value) && value.length >= field.minItems && value.length <= field.maxItems &&
        new Set(value).size === value.length && value.every(item => typeof item === 'string' &&
          (field.items.enum ? field.items.enum.includes(item) : item.length > 0 && item.length <= field.items.maxLength));
    }
    if (field.type === 'integer') {
      return Number.isSafeInteger(value) && value >= field.minimum && value <= field.maximum;
    }
    if (field.type === 'string') {
      return typeof value === 'string' && value.length >= (field.minLength ?? 0) && value.length <= field.maxLength;
    }
    return typeof value === field.type;
  });
}
