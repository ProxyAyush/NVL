let apiOrigin = '';
let accessToken;

export function setSharedAccess(origin,token) {
  apiOrigin = origin;
  accessToken = token;
}

export async function sharedRequest(path = '',data) {
  const headers = {};
  if (accessToken) headers.Authorization = 'Bearer '+accessToken;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const body = data === undefined ? undefined : JSON.stringify(data);
  const response = await fetch(apiOrigin+'/api/workspace'+path,{
    method:data === undefined ? 'GET' : 'POST',
    headers,
    credentials:accessToken ? 'omit' : 'same-origin',
    cache:'no-store',
    signal:AbortSignal.timeout(7000),
    ...(body === undefined ? {} : {body,keepalive:new TextEncoder().encode(body).length < 58000})
  });
  const payload = await response.json().catch(()=>({}));
  if (!response.ok) throw Object.assign(new Error(payload.error ?? 'Shared saving is temporarily unavailable.'),{status:response.status});
  return payload;
}
