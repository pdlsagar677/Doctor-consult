import { create } from "zustand";
import { getSocket } from "@/lib/socket";

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
  ],
};

interface IncomingCall {
  callerId: string;
  callerName: string;
  callerType: string;
  appointmentId: string;
  callType: "video" | "audio";
}

interface CallState {
  status: "idle" | "calling" | "ringing" | "in-call";
  callType: "video" | "audio";
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  callDuration: number;
  incomingCall: IncomingCall | null;
  currentAppointmentId: string | null;
  peerId: string | null;
  peerName: string | null;
  error: string | null;
}

interface CallActions {
  startCall: (
    receiverId: string,
    receiverName: string,
    appointmentId: string,
    callType: "video" | "audio"
  ) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  setupCallListeners: () => void;
  removeCallListeners: () => void;
  cleanup: () => void;
}

// Module-level refs (not in Zustand to avoid serialization issues)
let peerConnection: RTCPeerConnection | null = null;
let durationInterval: ReturnType<typeof setInterval> | null = null;
let pendingIceCandidates: RTCIceCandidateInit[] = [];
let listenersAttached = false;
// Track who is the caller to know who creates the offer
let isCaller = false;

export const useCallStore = create<CallState & CallActions>((set, get) => ({
  status: "idle",
  callType: "video",
  localStream: null,
  remoteStream: null,
  isMuted: false,
  isCameraOff: false,
  callDuration: 0,
  incomingCall: null,
  currentAppointmentId: null,
  peerId: null,
  peerName: null,
  error: null,

  startCall: async (receiverId, receiverName, appointmentId, callType) => {
    const socket = getSocket();
    if (!socket?.connected) {
      set({ error: "Socket not connected" });
      return;
    }

    try {
      const stream = await getMedia(callType);
      isCaller = true;
      set({
        status: "calling",
        callType,
        localStream: stream,
        currentAppointmentId: appointmentId,
        peerId: receiverId,
        peerName: receiverName,
        error: null,
      });

      socket.emit("call:user", { receiverId, appointmentId, callType });
    } catch (err: any) {
      set({ error: "Failed to access camera/microphone" });
    }
  },

  acceptCall: async () => {
    const { incomingCall } = get();
    if (!incomingCall) return;

    const socket = getSocket();
    if (!socket?.connected) return;

    try {
      const stream = await getMedia(incomingCall.callType);
      isCaller = false;
      set({
        status: "in-call",
        callType: incomingCall.callType,
        localStream: stream,
        currentAppointmentId: incomingCall.appointmentId,
        peerId: incomingCall.callerId,
        peerName: incomingCall.callerName,
        incomingCall: null,
        error: null,
      });

      socket.emit("call:accept", {
        callerId: incomingCall.callerId,
        appointmentId: incomingCall.appointmentId,
      });

      // Receiver inits peer connection and waits for the offer from caller
      initPeerConnection(stream, set, get);
    } catch (err: any) {
      set({ error: "Failed to access camera/microphone" });
    }
  },

  rejectCall: () => {
    const { incomingCall } = get();
    if (!incomingCall) return;

    const socket = getSocket();
    if (socket) {
      socket.emit("call:reject", {
        callerId: incomingCall.callerId,
        appointmentId: incomingCall.appointmentId,
      });
    }

    set({ incomingCall: null, status: "idle" });
  },

  endCall: () => {
    const { currentAppointmentId, localStream } = get();
    const socket = getSocket();

    if (socket && currentAppointmentId) {
      socket.emit("call:end", { appointmentId: currentAppointmentId });
    }

    cleanupCall(localStream);
    set({
      status: "idle",
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isCameraOff: false,
      callDuration: 0,
      currentAppointmentId: null,
      peerId: null,
      peerName: null,
      error: null,
      incomingCall: null,
    });
  },

  toggleMute: () => {
    const { localStream, isMuted } = get();
    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = isMuted; // toggle: if muted, enable; if not muted, disable
      });
      set({ isMuted: !isMuted });
    }
  },

  toggleCamera: () => {
    const { localStream, isCameraOff } = get();
    if (localStream) {
      localStream.getVideoTracks().forEach((track) => {
        track.enabled = isCameraOff;
      });
      set({ isCameraOff: !isCameraOff });
    }
  },

  setupCallListeners: () => {
    const socket = getSocket();
    if (!socket || listenersAttached) return;
    listenersAttached = true;

    // Incoming call
    socket.on("call:incoming", (data: IncomingCall) => {
      const { status } = get();
      if (status !== "idle") {
        // Auto-reject if already in a call
        socket.emit("call:reject", {
          callerId: data.callerId,
          appointmentId: data.appointmentId,
        });
        return;
      }
      set({ incomingCall: data, status: "ringing" });
    });

    // Call accepted — only the CALLER creates the offer
    socket.on("call:accepted", async () => {
      const { localStream, status } = get();
      if (!isCaller || status !== "calling" || !localStream) return;

      set({ status: "in-call" });
      initPeerConnection(localStream, set, get);

      // Small delay to ensure peer connection is fully ready
      await new Promise((r) => setTimeout(r, 100));

      if (peerConnection) {
        try {
          const offer = await peerConnection.createOffer();
          await peerConnection.setLocalDescription(offer);
          const { peerId } = get();
          socket.emit("webrtc:offer", { to: peerId, offer });
        } catch (err) {
          console.error("Error creating offer:", err);
        }
      }
    });

    // Receive offer (receiver side)
    socket.on("webrtc:offer", async ({ from, offer }) => {
      if (!peerConnection) {
        console.warn("Received offer but no peer connection");
        return;
      }
      try {
        await peerConnection.setRemoteDescription(
          new RTCSessionDescription(offer)
        );

        // Flush any queued ICE candidates
        for (const candidate of pendingIceCandidates) {
          await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
        }
        pendingIceCandidates = [];

        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        socket.emit("webrtc:answer", { to: from, answer });
      } catch (err) {
        console.error("Error handling offer:", err);
      }
    });

    // Receive answer (caller side)
    socket.on("webrtc:answer", async ({ answer }) => {
      if (!peerConnection) return;
      try {
        await peerConnection.setRemoteDescription(
          new RTCSessionDescription(answer)
        );

        // Flush any queued ICE candidates
        for (const candidate of pendingIceCandidates) {
          await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
        }
        pendingIceCandidates = [];
      } catch (err) {
        console.error("Error handling answer:", err);
      }
    });

    // ICE candidates — queue if remote description not set yet
    socket.on("webrtc:ice-candidate", async ({ candidate }) => {
      if (!candidate) return;

      if (peerConnection?.remoteDescription) {
        try {
          await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.error("Error adding ICE candidate:", err);
        }
      } else {
        // Queue until remote description is set
        pendingIceCandidates.push(candidate);
      }
    });

    // Call rejected
    socket.on("call:rejected", () => {
      const { localStream } = get();
      cleanupCall(localStream);
      set({
        status: "idle",
        localStream: null,
        remoteStream: null,
        error: "Call was rejected",
        currentAppointmentId: null,
        peerId: null,
        peerName: null,
      });
    });

    // Call ended by peer
    socket.on("call:ended", () => {
      const { localStream } = get();
      cleanupCall(localStream);
      set({
        status: "idle",
        localStream: null,
        remoteStream: null,
        callDuration: 0,
        currentAppointmentId: null,
        peerId: null,
        peerName: null,
        incomingCall: null,
      });
    });

    // No answer (30s timeout)
    socket.on("call:no-answer", () => {
      const { localStream } = get();
      cleanupCall(localStream);
      set({
        status: "idle",
        localStream: null,
        remoteStream: null,
        error: "No answer",
        currentAppointmentId: null,
        peerId: null,
        peerName: null,
      });
    });

    // Call missed (receiver side — timeout)
    socket.on("call:missed", () => {
      set({ incomingCall: null, status: "idle" });
    });

    // Error
    socket.on("call:error", ({ message }) => {
      const { localStream } = get();
      cleanupCall(localStream);
      set({
        status: "idle",
        localStream: null,
        remoteStream: null,
        error: message,
        currentAppointmentId: null,
        peerId: null,
        peerName: null,
      });
    });
  },

  removeCallListeners: () => {
    const socket = getSocket();
    if (!socket) return;
    listenersAttached = false;

    socket.off("call:incoming");
    socket.off("call:accepted");
    socket.off("call:rejected");
    socket.off("call:ended");
    socket.off("call:no-answer");
    socket.off("call:missed");
    socket.off("call:error");
    socket.off("webrtc:offer");
    socket.off("webrtc:answer");
    socket.off("webrtc:ice-candidate");
  },

  cleanup: () => {
    const { localStream } = get();
    get().removeCallListeners();
    cleanupCall(localStream);
    set({
      status: "idle",
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isCameraOff: false,
      callDuration: 0,
      incomingCall: null,
      currentAppointmentId: null,
      peerId: null,
      peerName: null,
      error: null,
    });
  },
}));

// --- Helper functions ---

async function getMedia(callType: "video" | "audio"): Promise<MediaStream> {
  const constraints: MediaStreamConstraints = {
    audio: true,
    video: callType === "video" ? { width: 640, height: 480 } : false,
  };

  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch {
    // Fallback to audio only if video fails
    if (callType === "video") {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    throw new Error("Cannot access microphone");
  }
}

function initPeerConnection(
  localStream: MediaStream,
  set: (state: Partial<CallState>) => void,
  get: () => CallState & CallActions
) {
  if (peerConnection) {
    peerConnection.close();
  }

  pendingIceCandidates = [];
  peerConnection = new RTCPeerConnection(ICE_SERVERS);

  // Add local tracks
  localStream.getTracks().forEach((track) => {
    peerConnection!.addTrack(track, localStream);
  });

  // Handle remote stream
  const remoteStream = new MediaStream();
  set({ remoteStream });

  peerConnection.ontrack = (event) => {
    event.streams[0].getTracks().forEach((track) => {
      remoteStream.addTrack(track);
    });
    // Force a re-set to trigger UI update
    set({ remoteStream });

    // Start call timer
    if (!durationInterval) {
      durationInterval = setInterval(() => {
        set({ callDuration: get().callDuration + 1 });
      }, 1000);
    }
  };

  // ICE candidates
  const socket = getSocket();
  peerConnection.onicecandidate = (event) => {
    if (event.candidate && socket) {
      const { peerId } = get();
      socket.emit("webrtc:ice-candidate", {
        to: peerId,
        candidate: event.candidate,
      });
    }
  };

  // Connection state
  peerConnection.onconnectionstatechange = () => {
    const state = peerConnection?.connectionState;
    console.log("Peer connection state:", state);
    if (state === "disconnected" || state === "failed") {
      console.warn("Peer connection lost");
    }
  };

  peerConnection.oniceconnectionstatechange = () => {
    console.log("ICE connection state:", peerConnection?.iceConnectionState);
  };
}

function cleanupCall(localStream: MediaStream | null) {
  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
  }

  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

  if (durationInterval) {
    clearInterval(durationInterval);
    durationInterval = null;
  }

  pendingIceCandidates = [];
  isCaller = false;
}
