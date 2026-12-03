import { describe, expect, it, vi } from 'vitest';
import type { IAllExecuteFunctions } from 'n8n-workflow';
import { ApiClient } from '../../nodes/Mittwald/api';
import { parsePaginationHeader } from '../../nodes/Mittwald/api/pagination';

interface FakeResponse {
	body: unknown;
	headers?: Record<string, string>;
}

/** An execution context whose authenticated HTTP helper replays the given responses. */
function fakeNode(...responses: FakeResponse[]) {
	const httpRequestWithAuthentication = vi.fn();
	for (const response of responses) {
		httpRequestWithAuthentication.mockResolvedValueOnce({
			statusCode: 200,
			headers: {},
			...response,
		});
	}
	// More requests than expected must fail loudly rather than return undefined.
	httpRequestWithAuthentication.mockRejectedValue(new Error('Unexpected extra request'));

	const node = {
		logger: { info: vi.fn() },
		helpers: { httpRequestWithAuthentication },
	} as unknown as IAllExecuteFunctions;

	return { node, httpRequestWithAuthentication };
}

const entries = (from: number, count: number) =>
	Array.from({ length: count }, (_, index) => ({ id: from + index }));

describe('ApiClient.requestList', () => {
	it('sends skip and limit next to the caller query', async () => {
		const { node, httpRequestWithAuthentication } = fakeNode(
			{ body: entries(0, 3), headers: { 'x-pagination-totalcount': '5' } },
			{ body: entries(3, 2), headers: { 'x-pagination-totalcount': '5' } },
		);

		const items = await new ApiClient(node).requestList({
			path: '/projects',
			qs: { serverId: 'abc' },
			pagination: { returnAll: true, limit: 50 },
			pageSize: 3,
		});

		expect(items).toEqual(entries(0, 5));
		const [credentialName, firstRequest] = httpRequestWithAuthentication.mock.calls[0];
		expect(credentialName).toBe('mittwaldApi');
		expect(firstRequest).toMatchObject({
			method: 'GET',
			url: '/projects',
			qs: { serverId: 'abc', skip: 0, limit: 3 },
		});
		expect(httpRequestWithAuthentication.mock.calls[1][1]).toMatchObject({
			qs: { serverId: 'abc', skip: 3, limit: 3 },
		});
	});

	it('uses the configured page size of 1000 by default', async () => {
		const { node, httpRequestWithAuthentication } = fakeNode({ body: entries(0, 2) });

		await new ApiClient(node).requestList({
			path: '/projects',
			pagination: { returnAll: true, limit: 50 },
		});

		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			qs: { skip: 0, limit: 1000 },
		});
	});

	it('stops on a full page once the total count header says everything is there', async () => {
		const { node, httpRequestWithAuthentication } = fakeNode({
			body: entries(0, 3),
			headers: { 'x-pagination-totalcount': '3', 'x-pagination-limit': '3' },
		});

		const items = await new ApiClient(node).requestList({
			path: '/projects',
			pagination: { returnAll: true, limit: 50 },
			pageSize: 3,
		});

		expect(items).toEqual(entries(0, 3));
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('keeps going after a server-capped page, using the applied limit header', async () => {
		const { node, httpRequestWithAuthentication } = fakeNode(
			{ body: entries(0, 100), headers: { 'x-pagination-limit': '100' } },
			{ body: entries(100, 20), headers: { 'x-pagination-limit': '100' } },
		);

		const items = await new ApiClient(node).requestList({
			path: '/conversations',
			pagination: { returnAll: true, limit: 50 },
		});

		expect(items).toEqual(entries(0, 120));
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			qs: { skip: 0, limit: 1000 },
		});
		expect(httpRequestWithAuthentication.mock.calls[1][1]).toMatchObject({
			qs: { skip: 100, limit: 100 },
		});
	});

	it('requests only the limit when it is below the page size', async () => {
		const { node, httpRequestWithAuthentication } = fakeNode({
			body: entries(0, 2),
			headers: { 'x-pagination-totalcount': '15', 'x-pagination-limit': '2' },
		});

		const items = await new ApiClient(node).requestList({
			path: '/apps',
			pagination: { returnAll: false, limit: 2 },
		});

		expect(items).toEqual(entries(0, 2));
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			qs: { skip: 0, limit: 2 },
		});
	});

	it('fails when the endpoint does not return a list', async () => {
		const { node } = fakeNode({ body: { id: 'not-a-list' } });

		await expect(
			new ApiClient(node).requestList({
				path: '/projects',
				pagination: { returnAll: true, limit: 50 },
			}),
		).rejects.toThrow('GET /projects - Expected a list in the response body, got: object');
	});

	it('fails on a malformed pagination header', async () => {
		const { node } = fakeNode({
			body: entries(0, 1),
			headers: { 'x-pagination-totalcount': '12garbage' },
		});

		await expect(
			new ApiClient(node).requestList({
				path: '/projects',
				pagination: { returnAll: true, limit: 50 },
			}),
		).rejects.toThrow('Invalid value for pagination header x-pagination-totalcount: "12garbage"');
	});
});

describe('parsePaginationHeader', () => {
	it('returns undefined for a missing header', () => {
		expect(parsePaginationHeader({}, 'totalcount')).toBeUndefined();
	});

	it.each([
		['15', 15],
		[' 15 ', 15],
		['0', 0],
	])('reads %j as %d', (value, expected) => {
		expect(parsePaginationHeader({ 'x-pagination-limit': value }, 'limit')).toBe(expected);
	});

	it('accepts a fractional page, as the API sends for an unaligned skip', () => {
		expect(parsePaginationHeader({ 'x-pagination-page': '2.5' }, 'page')).toBe(2.5);
	});

	it.each(['12garbage', '', '-1', 'abc', '1e3', '2.5'])('rejects %j as a limit', (value) => {
		expect(() => parsePaginationHeader({ 'x-pagination-limit': value }, 'limit')).toThrow(
			'Invalid value for pagination header x-pagination-limit',
		);
	});
});
