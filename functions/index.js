import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";

initializeApp();

const db = getFirestore();

export const reserveTicket = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Login is required.");
  }

  const { tripId, seatNumber } = request.data || {};
  if (!tripId || !Number.isInteger(seatNumber)) {
    throw new HttpsError("invalid-argument", "tripId and seatNumber are required.");
  }

  const tripRef = db.collection("trips").doc(tripId);
  const ticketRef = db.collection("tickets").doc();

  await db.runTransaction(async (transaction) => {
    const tripSnap = await transaction.get(tripRef);
    if (!tripSnap.exists) {
      throw new HttpsError("not-found", "Trip not found.");
    }

    const trip = tripSnap.data();
    if ((trip.availableSeats || 0) <= 0) {
      throw new HttpsError("failed-precondition", "No seats available.");
    }

    transaction.update(tripRef, {
      availableSeats: FieldValue.increment(-1),
    });

    transaction.set(ticketRef, {
      userId: request.auth.uid,
      tripId,
      seatNumber,
      status: "active",
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return { ticketId: ticketRef.id };
});
