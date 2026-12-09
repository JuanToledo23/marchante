"""In-process publish/subscribe of payments to connected Caja pages.

Single machine only (ADR-8): subscribers live in this process's memory. Anything
missed (restart, disconnect) is replayed from the database by id.
"""

import asyncio
from collections import defaultdict
from typing import Any

# A slow or stuck page must not grow memory without bound; it will catch up by
# replay from the database after reconnecting.
QUEUE_MAX = 1000


class Broadcaster:
    def __init__(self) -> None:
        self._subscribers: dict[int, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)

    def subscribe(self, stall_id: int) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=QUEUE_MAX)
        self._subscribers[stall_id].add(queue)
        return queue

    def unsubscribe(self, stall_id: int, queue: asyncio.Queue[dict[str, Any]]) -> None:
        queues = self._subscribers.get(stall_id)
        if queues is None:
            return
        queues.discard(queue)
        if not queues:
            self._subscribers.pop(stall_id, None)

    def publish(self, stall_id: int, payment: dict[str, Any]) -> int:
        """Deliver to every subscriber of the stall. Returns the number of deliveries."""
        delivered = 0
        for queue in list(self._subscribers.get(stall_id, ())):
            try:
                queue.put_nowait(payment)
                delivered += 1
            except asyncio.QueueFull:
                pass
        return delivered

    def subscriber_count(self, stall_id: int) -> int:
        return len(self._subscribers.get(stall_id, ()))


broadcaster = Broadcaster()
