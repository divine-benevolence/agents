"""Human in the loop with a durable pause: a LangGraph interrupt.

    pip install langgraph
    python approval_graph.py
"""
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import START, StateGraph
from langgraph.types import Command, interrupt


class Refund(TypedDict):
    order_id: str
    amount: float
    status: str


def approve(state: Refund) -> dict:
    # On resume, this node runs again from the top, and interrupt() returns the answer.
    answer = interrupt(f"Refund ${state['amount']:.2f} on order {state['order_id']}?")
    return {"status": "approved" if answer == "yes" else "rejected"}


graph = (StateGraph(Refund).add_node(approve).add_edge(START, "approve")
         .compile(checkpointer=InMemorySaver()))  # in production, a database checkpointer

if __name__ == "__main__":
    run = {"configurable": {"thread_id": "refund-A42"}}
    paused = graph.invoke({"order_id": "A42", "amount": 120.0, "status": "pending"}, run)
    print(paused["__interrupt__"][0].value)  # the question, for a person

    # Minutes or days later, from any process that shares the checkpointer:
    print(graph.invoke(Command(resume="yes"), run)["status"])
