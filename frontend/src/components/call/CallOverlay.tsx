"use client";

import { useCallStore } from "@/store/callStore";
import { useEffect, useRef } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Phone,
  PhoneOff,
  PhoneIncoming,
  User,
} from "lucide-react";

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export default function CallOverlay() {
  const {
    status,
    callType,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    callDuration,
    incomingCall,
    peerName,
    error,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
  } = useCallStore();

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => {
        useCallStore.setState({ error: null });
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  if (status === "idle" && !error) return null;

  // Error toast
  if (status === "idle" && error) {
    return (
      <div className="fixed top-4 right-4 z-[9999] bg-red-600 text-white px-4 py-3 rounded-lg shadow-lg">
        <p className="text-sm font-medium">{error}</p>
      </div>
    );
  }

  // Incoming call (ringing)
  if (status === "ringing" && incomingCall) {
    return (
      <div className="fixed inset-0 z-[9999] bg-black/70 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-6 sm:p-8 w-full max-w-xs text-center shadow-2xl">
          <div className="relative mx-auto w-20 h-20 sm:w-24 sm:h-24 mb-5">
            <div className="absolute inset-0 rounded-full bg-green-100 animate-ping opacity-30" />
            <div className="absolute inset-2 rounded-full bg-green-100 animate-ping opacity-20" />
            <div className="relative w-full h-full rounded-full bg-gradient-to-br from-green-400 to-green-600 flex items-center justify-center">
              <User className="w-10 h-10 sm:w-12 sm:h-12 text-white" />
            </div>
          </div>

          <h3 className="text-lg sm:text-xl font-semibold text-gray-900 mb-1">
            {incomingCall.callerName}
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 mb-1 capitalize">
            {incomingCall.callerType}
          </p>
          <p className="text-xs sm:text-sm text-gray-400 mb-6">
            Incoming {incomingCall.callType} call...
          </p>

          <div className="flex justify-center gap-6">
            <button
              onClick={rejectCall}
              className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-600 active:bg-red-700 flex items-center justify-center transition-colors shadow-lg"
            >
              <PhoneOff className="w-6 h-6 text-white" />
            </button>
            <button
              onClick={acceptCall}
              className="w-14 h-14 rounded-full bg-green-500 hover:bg-green-600 active:bg-green-700 flex items-center justify-center transition-colors shadow-lg"
            >
              <PhoneIncoming className="w-6 h-6 text-white" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Calling (outgoing, waiting for answer)
  if (status === "calling") {
    return (
      <div className="fixed inset-0 z-[9999] overflow-hidden bg-gradient-to-b from-gray-900 to-gray-800 flex flex-col items-center justify-center text-white p-4">
        <div className="relative w-24 h-24 sm:w-28 sm:h-28 mb-6">
          <div className="absolute inset-0 rounded-full bg-blue-500/20 animate-ping" />
          <div className="relative w-full h-full rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center">
            <User className="w-12 h-12 sm:w-14 sm:h-14 text-white" />
          </div>
        </div>

        <h3 className="text-xl sm:text-2xl font-semibold mb-2 text-center truncate max-w-[80%]">
          {peerName}
        </h3>
        <p className="text-gray-400 mb-10">Calling...</p>

        <button
          onClick={endCall}
          className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-600 active:bg-red-700 flex items-center justify-center transition-colors shadow-lg"
        >
          <PhoneOff className="w-6 h-6 text-white" />
        </button>
      </div>
    );
  }

  // In-call
  if (status === "in-call") {
    const isVideoCall = callType === "video";

    return (
      <div className="fixed inset-0 z-[9999] overflow-hidden bg-gray-900 flex flex-col">
        {/* Top bar */}
        <div className="shrink-0 z-10 bg-gradient-to-b from-black/70 to-transparent px-3 py-2 sm:px-4 sm:py-3">
          <h3 className="text-white font-semibold text-sm sm:text-base truncate">
            {peerName}
          </h3>
          <p className="text-gray-300 text-xs sm:text-sm">
            {isVideoCall ? "Video Call" : "Voice Call"} &middot;{" "}
            {formatDuration(callDuration)}
          </p>
        </div>

        {/* Main content area */}
        <div className="flex-1 relative min-h-0">
          {isVideoCall ? (
            <>
              {/* Remote video */}
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />

              {/* No remote video fallback */}
              {!remoteStream && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-full bg-gray-700 flex items-center justify-center">
                    <User className="w-12 h-12 sm:w-16 sm:h-16 text-gray-400" />
                  </div>
                </div>
              )}

              {/* Local video PIP */}
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="absolute bottom-20 right-3 w-24 h-32 sm:w-32 sm:h-44 rounded-lg sm:rounded-xl object-cover border-2 border-white/30 shadow-lg bg-gray-800"
              />
            </>
          ) : (
            // Voice call
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-6">
              <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-full bg-gradient-to-br from-indigo-400 to-indigo-600 flex items-center justify-center">
                <User className="w-12 h-12 sm:w-16 sm:h-16 text-white" />
              </div>
              <div>
                <h3 className="text-white text-xl sm:text-2xl font-semibold text-center">
                  {peerName}
                </h3>
                <p className="text-gray-400 text-center mt-1 text-sm">
                  {formatDuration(callDuration)}
                </p>
              </div>
              <audio ref={remoteVideoRef as any} autoPlay className="hidden" />
            </div>
          )}
        </div>

        {/* Control bar */}
        <div className="shrink-0 pb-6 pt-3 sm:pb-8 flex items-center justify-center gap-4 sm:gap-5 bg-gradient-to-t from-black/70 to-transparent">
          <button
            onClick={toggleMute}
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors shadow-lg ${
              isMuted
                ? "bg-red-500 hover:bg-red-600"
                : "bg-white/20 hover:bg-white/30"
            }`}
          >
            {isMuted ? (
              <MicOff className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            ) : (
              <Mic className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            )}
          </button>

          {isVideoCall && (
            <button
              onClick={toggleCamera}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors shadow-lg ${
                isCameraOff
                  ? "bg-red-500 hover:bg-red-600"
                  : "bg-white/20 hover:bg-white/30"
              }`}
            >
              {isCameraOff ? (
                <VideoOff className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              ) : (
                <Video className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              )}
            </button>
          )}

          <button
            onClick={endCall}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-red-500 hover:bg-red-600 active:bg-red-700 flex items-center justify-center transition-colors shadow-lg"
          >
            <Phone className="w-6 h-6 sm:w-7 sm:h-7 text-white rotate-[135deg]" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
