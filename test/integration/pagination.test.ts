import { expect } from 'vitest';
import type { MittwaldAPIV2Client } from '@mittwald/api-client';
import { apiPathPrefix, createNodeApiClient } from './helpers';
import { integrationDescribe, readRequiredString, testcase } from './testcase';

/** Identity of a list entry; most endpoints use `id`, a few their own key. */
const entryKey = (entry: Record<string, unknown>): string =>
	String(entry.id ?? entry.customerId ?? entry.conversationId ?? entry.domainId ?? '');

const fetchInOneRequest = async (mittwaldApi: MittwaldAPIV2Client, path: string) => {
	const response = await mittwaldApi.axios.get(`${apiPathPrefix}${path}`, {
		params: { limit: 1000 },
	});
	return (response.data as Array<Record<string, unknown>>).map(entryKey);
};

integrationDescribe('Pagination of List operations (integration)', () => {
	// Covers the n8n side: the Return All / Limit fields reach the operation and
	// shape its output. The app catalogue is read-only and the same everywhere.
	testcase('returns every entry by default and as many as the limit allows', async (context) => {
		const response = await context.mittwaldApi.app.listApps({ queryParameters: { limit: 1 } });
		expect(response.status).toBe(200);
		const totalCount = Number(response.headers['x-pagination-totalcount']);
		expect(totalCount).toBeGreaterThan(3);

		// A node without the fields (as in workflows saved before pagination) returns everything.
		const byDefault = await context.runOperation({
			resource: 'App',
			operation: 'List Apps',
		});
		expect(byDefault.items).toHaveLength(totalCount);

		const returnAll = await context.runOperation({
			resource: 'App',
			operation: 'List Apps',
			parameters: { returnAll: true },
		});
		expect(returnAll.items).toHaveLength(totalCount);

		const limited = await context.runOperation({
			resource: 'App',
			operation: 'List Apps',
			parameters: { returnAll: false, limit: 3 },
		});
		expect(limited.items.map((item) => readRequiredString(item.json, 'id'))).toEqual(
			returnAll.items.slice(0, 3).map((item) => readRequiredString(item.json, 'id')),
		);

		const limitAboveTotal = await context.runOperation({
			resource: 'App',
			operation: 'List Apps',
			parameters: { returnAll: false, limit: totalCount + 50 },
		});
		expect(limitAboveTotal.items).toHaveLength(totalCount);
	});

	// Covers the page walk against the live API: with a page size of 2, every
	// list with more than two entries is fetched across several pages and must
	// come back exactly as a single large request returns it, without gaps or
	// duplicates. Runs on the paginated endpoints the test account can list.
	testcase(
		'walks pages of the paginated endpoints without gaps or duplicates',
		async (context) => {
			const apiClient = createNodeApiClient(context.mittwaldApi.axios);

			const paths = [
				'/apps',
				'/system-softwares',
				'/app-installations',
				'/projects',
				'/servers',
				'/customers',
				'/conversations',
				'/domains',
				'/ingresses',
				'/mail-addresses',
			];

			const projects = await fetchInOneRequest(context.mittwaldApi, '/projects');
			if (projects.length > 0) {
				const project = projects[0];
				paths.push(
					...[
						'app-installations',
						'backups',
						'registries',
						'volumes',
						'services',
						'cronjobs',
						'memberships',
						'invites',
						'ssh-users',
						'sftp-users',
						'mail-addresses',
						'delivery-boxes',
					].map((list) => `/projects/${project}/${list}`),
				);
			}
			if (context.env.customerId) {
				paths.push(`/customers/${context.env.customerId}/invoices`);
			}

			let crossedPageBoundary = false;
			for (const path of paths) {
				const expected = await fetchInOneRequest(context.mittwaldApi, path);

				const walked = await apiClient.requestList<Record<string, unknown>>({
					path,
					pageSize: 2,
					pagination: { returnAll: true, limit: 50 },
				});
				expect(walked.map(entryKey), path).toEqual(expected);

				const limited = await apiClient.requestList<Record<string, unknown>>({
					path,
					pageSize: 2,
					pagination: { returnAll: false, limit: 3 },
				});
				expect(limited.map(entryKey), `${path} (limit 3)`).toEqual(expected.slice(0, 3));

				crossedPageBoundary ||= expected.length > 2;
			}

			// /apps alone has more than two entries, so at least one walk spans pages.
			expect(crossedPageBoundary).toBe(true);
		},
		300_000,
	);
});
