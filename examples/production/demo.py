"""Run one traced task. The answer streams; the spans print when the run ends.

    pip install anthropic opentelemetry-sdk
    python demo.py "What time is it in Tokyo?"
"""
import sys
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter

provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(ConsoleSpanExporter()))  # or an OTLP exporter
trace.set_tracer_provider(provider)  # before the first model call

import runtime  # noqa: E402

TOOLS = [{
    "name": "get_time",
    "description": "The current local time for an IANA time zone, such as Asia/Tokyo.",
    "input_schema": {"type": "object", "additionalProperties": False, "required": ["timezone"],
                     "properties": {"timezone": {"type": "string"}}},
}]


def run_tool(name: str, args: dict, call_id: str) -> str:
    return datetime.now(ZoneInfo(args["timezone"])).strftime("%H:%M on %A")


if __name__ == "__main__":
    runtime.run(f"demo-{uuid.uuid4().hex[:8]}", sys.argv[1], TOOLS, run_tool)
    print()
    provider.shutdown()  # flush the remaining spans
