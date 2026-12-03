import { config } from '../shared';
import type { RequestConfig, RequestConfigWithPagination, Response } from './types';

/**
 * Reads a numeric `X-Pagination-<subject>` response header. Returns undefined
 * when the header is missing and throws when its value is anything but a
 * non-negative whole number. Only `page` may be a decimal: the API reports a
 * fractional X-Pagination-Page when `skip` is not a multiple of `limit`.
 */
export const parsePaginationHeader = (
	headers: Response['headers'],
	subject: string,
): number | undefined => {
	const headerName = `x-pagination-${subject}`;
	const rawValue = headers[headerName];
	if (typeof rawValue !== 'string') {
		return undefined;
	}

	const value = rawValue.trim();
	const pattern = subject === 'page' ? /^\d+(\.\d+)?$/ : /^\d+$/;
	if (!pattern.test(value)) {
		throw new Error(`Invalid value for pagination header ${headerName}: "${rawValue}"`);
	}
	return Number(value);
};

export const setupPagination = <TRequestBody, TResponseBody>(
	requestConfig: RequestConfig<TRequestBody, TResponseBody> & Partial<RequestConfigWithPagination>,
) => {
	let requestConfigWithPagination = requestConfig;
	const paginationConfig = requestConfig.pagination;

	if (paginationConfig) {
		const { token = '1', pageSize = config.apiPaginationPageSize } = paginationConfig;

		const page = parseInt(token, 10);
		if (isNaN(page)) {
			throw new Error(
				`Invalid pagination token: ${token}. Expected a string representing a number.`,
			);
		}

		const paginationHeader = { page, limit: pageSize };
		requestConfigWithPagination = {
			...requestConfig,
			qs: {
				...requestConfig.qs,
				...paginationHeader,
			},
			pagination: undefined,
		};
	}

	return {
		enabled: !!paginationConfig,
		requestConfig: requestConfigWithPagination,
		withPaginationToken: (fullResponse: Response<TResponseBody>) => {
			const { headers } = fullResponse;

			const page = parsePaginationHeader(headers, 'page');
			const limit = parsePaginationHeader(headers, 'limit');
			const totalcount = parsePaginationHeader(headers, 'totalcount');

			if (page === undefined || limit === undefined || totalcount === undefined) {
				return fullResponse;
			}

			const hasMorePages = page * limit < totalcount;
			const nextPage = hasMorePages ? page + 1 : undefined;

			return {
				...fullResponse,
				nextPaginationToken: nextPage?.toString(),
			} satisfies Response<TResponseBody>;
		},
	};
};
