import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor, ConsoleSpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { startActiveObservation, propagateAttributes, updateActiveObservation } from '@langfuse/tracing';
import { LangfuseClient } from '@langfuse/client';

const DEFAULT_LANGFUSE_URL = 'https://cloud.langfuse.com';
const OTLP_TRACES_PATH = '/api/public/otel/v1/traces';
const LANGFUSE_INGESTION_VERSION = '4';

let tracingEnabled = false;
const untraced = { update() {}, traceId: undefined };

function langfuseProcessor() {
	const base = (process.env.LANGFUSE_BASE_URL ?? DEFAULT_LANGFUSE_URL).replace(/\/+$/, '');
	const credentials = Buffer.from(
		`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`,
	).toString('base64');
	const exporter = new OTLPTraceExporter({
		url: `${base}${OTLP_TRACES_PATH}`,
		headers: {
			Authorization: `Basic ${credentials}`,
			'x-langfuse-ingestion-version': LANGFUSE_INGESTION_VERSION,
		},
	});
	return new BatchSpanProcessor({ exporter });
}

export function startTelemetry({ terminal = false } = {}) {
	const hasLangfuse = Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
	const spanProcessors = [];
	if (terminal) spanProcessors.push(new SimpleSpanProcessor({ exporter: new ConsoleSpanExporter() }));
	if (hasLangfuse) spanProcessors.push(langfuseProcessor());
	if (!spanProcessors.length) return null;

	const sdk = new NodeSDK({ spanProcessors });
	sdk.start();
	tracingEnabled = true;
	return { client: hasLangfuse ? new LangfuseClient() : null, shutdown: () => sdk.shutdown() };
}

function observe(name, run, options) {
	if (!tracingEnabled) return run(untraced);
	return startActiveObservation(
		name,
		async (observation) => {
			try {
				return await run(observation);
			} catch (error) {
				observation.update({ level: 'ERROR', statusMessage: error.message });
				throw error;
			}
		},
		options,
	);
}

export function span(name, run, attributes = {}) {
	return observe(name, (observation) => {
		observation.update(attributes);
		return run(observation);
	});
}

export function turnTrace(threadId, fn) {
	if (!tracingEnabled) return fn(untraced);
	return span(
		'chat.turn',
		(observation) => propagateAttributes({ sessionId: threadId }, () => fn(observation)),
		{
			metadata: { threadId },
		},
	);
}

export function recordGeneration({ model, usage, id, latencyMs, input, output, finishReason }) {
	if (!tracingEnabled) return;
	const usageDetails = Object.fromEntries(
		Object.entries({
			input: usage?.prompt_tokens ?? usage?.input_tokens,
			output: usage?.completion_tokens ?? usage?.output_tokens,
			total: usage?.total_tokens,
		}).filter(([, value]) => Number.isFinite(value)),
	);
	updateActiveObservation(
		{
			model,
			input,
			output,
			usageDetails,
			...(Number.isFinite(usage?.cost) ? { costDetails: { total: usage.cost } } : {}),
			metadata: {
				providerRequestId: id ?? '',
				costReported: Number.isFinite(usage?.cost),
				...(finishReason && { finishReason }),
				...(Number.isFinite(latencyMs) ? { providerLatencyMs: latencyMs } : {}),
			},
		},
		{ asType: 'generation' },
	);
}

export function generation(name, fn, startTime) {
	return observe(name, () => fn(), { asType: 'generation', startTime });
}
