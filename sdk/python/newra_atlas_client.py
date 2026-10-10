"""NewRa Atlas v2 client. Python 3.10+, standard library only."""
import json
from urllib.request import Request, urlopen
from urllib.parse import urlencode, quote
from urllib.error import HTTPError


class AtlasClientError(Exception):
    def __init__(self, data, status):
        super().__init__(data.get('error', f'Atlas request failed ({status})'))
        self.status, self.code, self.details = status, data.get('code'), data.get('details', [])
        self.request_id = data.get('request_id')


class NewRaAtlasClient:
    def __init__(self, base_url='http://127.0.0.1:8000', timeout=30, token=None):
        self.base_url, self.timeout, self.token = base_url.rstrip('/'), timeout, token

    def request(self, route, method='GET', body=None):
        headers = {'Content-Type': 'application/json'} if body is not None else {}
        if self.token:
            headers['Authorization'] = f'Bearer {self.token}'
        request = Request(f'{self.base_url}/api/v2/atlas{route}', data=json.dumps(body).encode() if body is not None else None, headers=headers, method=method)
        try:
            with urlopen(request, timeout=self.timeout) as response:
                return json.load(response)
        except HTTPError as error:
            try:
                data = json.load(error)
            except ValueError:
                data = {'error': 'Atlas returned an unreadable error response'}
            data.setdefault('request_id', error.headers.get('X-Request-ID'))
            raise AtlasClientError(data, error.code) from error

    @staticmethod
    def _params(context):
        return {k: str(v).lower() if isinstance(v, bool) else v for k, v in context.items() if v is not None and v != ''}

    def resolve(self, context):
        return self.request('/resolve', 'POST', context)

    def resolve_get(self, context):
        return self.request('/resolve?' + urlencode(self._params(context)))

    def calculate(self, kind, context, inputs=None):
        return self.request('/calculate/' + kind, 'POST', {**(inputs or {}), 'context': context})

    def feed(self, product, context):
        return self.request('/feed/' + product + '?' + urlencode(self._params(context)))

    def compare(self, before, after):
        return self.request('/compare?' + urlencode({'before': before, 'after': after}))

    def catalogue(self, kind, filters=None):
        return self.request('/catalogue/' + quote(kind, safe='') + '?' + urlencode(self._params(filters or {})))

    def health(self):
        return self.request('/health/ready')

    def get_regulatory_profile(self, context):
        return self.resolve(context)
