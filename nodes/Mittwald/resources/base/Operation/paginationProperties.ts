import type { OperationPropertyConfig } from '../OperationProperty';

// Added to every operation registered with `paginated: true`. The names and
// texts follow n8n's conventions for list operations.

export const returnAllPropertyName = 'returnAll';
export const limitPropertyName = 'limit';

export const returnAllProperty: OperationPropertyConfig = {
	displayName: 'Return All',
	description: 'Whether to return all results or only up to a given limit',
	type: 'boolean',
	// Deliberately true, unlike n8n's usual false: n8n applies this default to
	// saved workflows that do not have the field yet. Before pagination existed,
	// List operations returned the API's first response, which holds up to the
	// endpoint's default page size (100 to 10,000 entries). A false default would
	// cut those workflows down to 50 entries.
	default: true,
};

export const limitProperty: OperationPropertyConfig = {
	displayName: 'Limit',
	description: 'Max number of results to return',
	type: 'number',
	default: 50,
	typeOptions: {
		minValue: 1,
	},
	displayOptions: {
		show: {
			[returnAllPropertyName]: [false],
		},
	},
};
