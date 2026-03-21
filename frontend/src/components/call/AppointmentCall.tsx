"use client";

import { Appointment } from "@/store/appointmentStore";
import { useCallStore } from "@/store/callStore";
import React, { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

interface AppointmentCallInterface {
  appointment: Appointment;
  currentUser: {
    id: string;
    name: string;
    role: "doctor" | "patient";
  };
  onCallEnd: () => void;
  joinConsultation: (appointmentId: string) => Promise<void>;
}

const AppointmentCall = ({
  appointment,
  currentUser,
  onCallEnd,
  joinConsultation,
}: AppointmentCallInterface) => {
  const { status, error, startCall } = useCallStore();
  const hasInitiated = useRef(false);
  const [callStarted, setCallStarted] = useState(false);

  // Determine peer info
  const peerId =
    currentUser.role === "doctor"
      ? typeof appointment.patientId === "object"
        ? appointment.patientId._id
        : appointment.patientId
      : typeof appointment.doctorId === "object"
        ? appointment.doctorId._id
        : appointment.doctorId;

  const peerName =
    currentUser.role === "doctor"
      ? typeof appointment.patientId === "object"
        ? appointment.patientId.name
        : "Patient"
      : typeof appointment.doctorId === "object"
        ? `Dr. ${appointment.doctorId.name}`
        : "Doctor";

  const callType =
    appointment.consultationType === "Video Consultation" ? "video" : "audio";

  // Initiate call on mount
  useEffect(() => {
    if (hasInitiated.current) return;
    hasInitiated.current = true;

    const initiate = async () => {
      try {
        await joinConsultation(appointment._id);
      } catch (err) {
        console.warn("Failed to update appointment status", err);
      }

      await startCall(peerId, peerName, appointment._id, callType);
      setCallStarted(true);
    };

    initiate();
  }, []);

  // Navigate back ONLY after call was started AND then returned to idle
  useEffect(() => {
    if (callStarted && status === "idle") {
      const timer = setTimeout(onCallEnd, 500);
      return () => clearTimeout(timer);
    }
  }, [callStarted, status, onCallEnd]);

  // The actual call UI is handled by CallOverlay (global component)
  // This just shows a background screen
  return (
    <div className="h-screen w-full flex flex-col items-center justify-center bg-gradient-to-br from-gray-900 to-gray-800 text-white">
      {status === "calling" || status === "in-call" ? null : (
        <>
          <Loader2 className="w-12 h-12 animate-spin text-blue-400 mb-4" />
          <p className="text-lg font-medium">Initiating call...</p>
          <p className="text-sm text-gray-400 mt-2">
            {callType === "video" ? "Video Consultation" : "Voice Call"}
          </p>
        </>
      )}
    </div>
  );
};

export default AppointmentCall;
