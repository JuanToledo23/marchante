"""In-process publish/subscribe of payments to connected Caja pages.

Single machine only (ADR-8): subscribers live in this process's memory. Anything
missed (restart, disconnect) is replayed from the database by id.

Each subscription belongs to a stall and, for a Caja, to one of its devices
(SPEC 06): switching a device off or deleting it ends that device's open
streams at once (`revoke`), without touching the stall's other devices.
"""

import asyncio
import weakref
from collections import defaultdict
from typing import Any

# A slow or stuck page must not grow memory without bound; it will catch up by
# replay from the database after reconnecting.
QUEUE_MAX = 1000

# Put in a device's queues by `revoke`: the stream that reads it says "revoked"
# and ends. Compared by identity, never sent.
REVOKED: dict[str, Any] = {"revoked": True}


class Broadcaster:
    def __init__(self) -> None:
        self._subscribers: dict[int, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._devices: dict[int, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        # Queues already revoked: a stream still replaying missed payments asks
        # `revoked` before each page and each payment, so the cut is immediate
        # even before it reads its queue (SPEC 06 section 2.2).
        self._revoked: weakref.WeakSet[asyncio.Queue[dict[str, Any]]] = weakref.WeakSet()

    def subscribe(self, stall_id: int, device_id: int | None = None) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=QUEUE_MAX)
        self._subscribers[stall_id].add(queue)
        if device_id is not None:
            self._devices[device_id].add(queue)
        return queue

    def unsubscribe(
        self, stall_id: int, queue: asyncio.Queue[dict[str, Any]], device_id: int | None = None
    ) -> None:
        _discard(self._subscribers, stall_id, queue)
        if device_id is not None:
            _discard(self._devices, device_id, queue)
        self._revoked.discard(queue)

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

    def revoke(self, stall_id: int, device_id: int) -> int:
        """End every open stream of the device. Returns how many there were.

        The queues stop receiving payments now; each gets REVOKED, which its
        stream reads next (a full queue drops its oldest payment to make room:
        the stream is closing anyway).
        """
        queues = self._devices.pop(device_id, set())
        for queue in queues:
            _discard(self._subscribers, stall_id, queue)
            self._revoked.add(queue)
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(REVOKED)
        return len(queues)

    def revoked(self, queue: asyncio.Queue[dict[str, Any]]) -> bool:
        """The device of this subscription was switched off or deleted."""
        return queue in self._revoked

    def subscriber_count(self, stall_id: int) -> int:
        return len(self._subscribers.get(stall_id, ()))

    def device_connected(self, device_id: int) -> bool:
        """A stream of this device is open right now ("Conectado ahora")."""
        return bool(self._devices.get(device_id))


def _discard(index: dict[int, set[asyncio.Queue[dict[str, Any]]]], key: int, queue) -> None:
    queues = index.get(key)
    if queues is None:
        return
    queues.discard(queue)
    if not queues:
        index.pop(key, None)


broadcaster = Broadcaster()
