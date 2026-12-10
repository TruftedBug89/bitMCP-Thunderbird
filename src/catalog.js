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

export function valid(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (!schema.required.every(key => Object.hasOwn(args, key))) return false;
  return Object.entries(args).every(([key, value]) => {
    if (!Object.hasOwn(schema.properties, key)) return false;
    const field = schema.properties[key];
    if (field.type === 'integer') {
      return Number.isSafeInteger(value) && value >= field.minimum && value <= field.maximum;
    }
    if (field.type === 'string') {
      return typeof value === 'string' && value.length >= (field.minLength ?? 0) && value.length <= field.maxLength;
    }
    return typeof value === field.type;
  });
}
