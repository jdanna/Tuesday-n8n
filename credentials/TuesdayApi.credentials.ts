import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class TuesdayApi implements ICredentialType {
	name = 'tuesdayApi';

	displayName = 'Tuesday API';

	icon: Icon = {
		light: 'file:../nodes/Tuesday/tuesday.svg',
		dark: 'file:../nodes/Tuesday/tuesday.dark.svg',
	};

	documentationUrl = 'https://github.com/jdanna/Tuesday/tree/main/n8n#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Tuesday URL',
			name: 'url',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'https://tuesday.example.com',
			description: 'The address you open Tuesday at',
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'tsk_…',
			description:
				'Create one in Tuesday under Settings → API keys. The node acts as you, with your access; a read-only key can only read, and a key limited to one workspace only sees that workspace.',
		},
		{
			displayName: 'Ignore SSL Issues (Insecure)',
			name: 'ignoreSslIssues',
			type: 'boolean',
			default: false,
			description: 'Whether to connect even if the SSL certificate is self-signed or invalid',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.url.replace(/\\/+$/, "")}}/api/v1',
			url: '/me',
			skipSslCertificateValidation: '={{$credentials.ignoreSslIssues}}',
		},
	};
}
