import type { IAllExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { ApiClient } from '../../../nodes/Mittwald/api';
import { config } from '../../../nodes/Mittwald/shared';

/** The version prefix of the node's base URL (`/v2`), which its request paths omit. */
export const apiPathPrefix = new URL(config.apiBaseUrl).pathname.replace(/\/$/, '');

/** The part of an axios instance this helper needs. */
interface HttpClient {
	request(config: {
		method?: string;
		url: string;
		params?: unknown;
		data?: unknown;
	}): Promise<{ status: number; data: unknown; headers: object }>;
}

/**
 * Builds the node's own `ApiClient` on top of an axios instance (for example
 * `context.mittwaldApi.axios`, which already carries the token and base URL),
 * so its logic can be checked against the live API without an n8n workflow.
 * Lets tests use settings the n8n UI does not expose, like a tiny page size.
 */
export const createNodeApiClient = (axios: HttpClient): ApiClient => {
	const node = {
		logger: { info: () => undefined },
		helpers: {
			httpRequestWithAuthentication: async (_credential: string, options: IHttpRequestOptions) => {
				const response = await axios.request({
					method: options.method,
					// The axios instance points at the bare origin; the node's paths omit the prefix.
					url: `${apiPathPrefix}${options.url}`,
					params: options.qs,
					data: options.body,
				});
				const headers = Object.fromEntries(
					Object.entries(response.headers).map(([name, value]) => [
						name.toLowerCase(),
						String(value),
					]),
				);
				return { statusCode: response.status, body: response.data, headers };
			},
		},
	} as unknown as IAllExecuteFunctions;

	return new ApiClient(node);
};
