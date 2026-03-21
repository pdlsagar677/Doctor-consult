const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");

const userSocketMap = {}; // userId -> socketId
const pendingCalls = {}; // visually: callId -> { caller, receiver, appointmentId, callType, timeoutId }
const activeCalls = {}; // callId -> { caller, receiver, appointmentId }

function getCallId(userId1, userId2) {
  return [userId1, userId2].sort().join("_");
}

function getReceiverSocketId(userId) {
  return userSocketMap[userId] || null;
}

function isUserInCall(userId) {
  for (const call of Object.values(activeCalls)) {
    if (call.caller === userId || call.receiver === userId) return true;
  }
  for (const call of Object.values(pendingCalls)) {
    if (call.caller === userId || call.receiver === userId) return true;
  }
  return false;
}

function initializeSocket(server) {
  const io = new Server(server, {
    cors: {
      origin: process.env.FRONTEND_URL
        ? process.env.FRONTEND_URL.split(",").map((s) => s.trim()).filter(Boolean)
        : ["http://localhost:3000"],
      credentials: true,
    },
  });

  // Auth middleware — verify JWT
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error("Authentication error"));

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.id;
      socket.userName = decoded.name;
      socket.userType = decoded.type; // 'doctor' or 'patient'
      next();
    } catch (err) {
      next(new Error("Authentication error"));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.userId;
    userSocketMap[userId] = socket.id;
    console.log(`User connected: ${socket.userName} (${userId})`);

    // Broadcast online users
    io.emit("getOnlineUsers", Object.keys(userSocketMap));

    // --- Call events (ringing flow) ---

    socket.on("call:user", ({ receiverId, appointmentId, callType }) => {
      const receiverSocketId = getReceiverSocketId(receiverId);

      if (!receiverSocketId) {
        socket.emit("call:error", { message: "User is offline" });
        return;
      }

      if (isUserInCall(receiverId)) {
        socket.emit("call:error", { message: "User is already in a call" });
        return;
      }

      if (isUserInCall(userId)) {
        socket.emit("call:error", { message: "You are already in a call" });
        return;
      }

      const callId = getCallId(userId, receiverId);

      // 30-second timeout
      const timeoutId = setTimeout(() => {
        if (pendingCalls[callId]) {
          delete pendingCalls[callId];
          socket.emit("call:no-answer", { appointmentId });
          io.to(receiverSocketId).emit("call:missed", { appointmentId });
        }
      }, 30000);

      pendingCalls[callId] = {
        caller: userId,
        receiver: receiverId,
        appointmentId,
        callType,
        timeoutId,
      };

      // Notify receiver
      io.to(receiverSocketId).emit("call:incoming", {
        callerId: userId,
        callerName: socket.userName,
        callerType: socket.userType,
        appointmentId,
        callType,
      });
    });

    socket.on("call:accept", ({ callerId, appointmentId }) => {
      const callId = getCallId(userId, callerId);
      const pending = pendingCalls[callId];

      if (!pending) {
        socket.emit("call:error", { message: "Call no longer available" });
        return;
      }

      clearTimeout(pending.timeoutId);

      activeCalls[callId] = {
        caller: pending.caller,
        receiver: pending.receiver,
        appointmentId: pending.appointmentId,
      };
      delete pendingCalls[callId];

      // Only notify the CALLER that the call was accepted
      const callerSocketId = getReceiverSocketId(callerId);
      if (callerSocketId) {
        io.to(callerSocketId).emit("call:accepted", {
          acceptedBy: userId,
          acceptedByName: socket.userName,
          appointmentId,
        });
      }
    });

    socket.on("call:reject", ({ callerId, appointmentId }) => {
      const callId = getCallId(userId, callerId);
      const pending = pendingCalls[callId];

      if (pending) {
        clearTimeout(pending.timeoutId);
        delete pendingCalls[callId];
      }

      const callerSocketId = getReceiverSocketId(callerId);
      if (callerSocketId) {
        io.to(callerSocketId).emit("call:rejected", {
          rejectedBy: userId,
          appointmentId,
        });
      }
    });

    socket.on("call:end", ({ appointmentId }) => {
      // Find and clean up the call
      for (const [callId, call] of Object.entries(activeCalls)) {
        if (call.appointmentId === appointmentId) {
          const peerId = call.caller === userId ? call.receiver : call.caller;
          const peerSocketId = getReceiverSocketId(peerId);
          if (peerSocketId) {
            io.to(peerSocketId).emit("call:ended", { appointmentId });
          }
          delete activeCalls[callId];
          return;
        }
      }

      // Also check pending calls
      for (const [callId, call] of Object.entries(pendingCalls)) {
        if (call.appointmentId === appointmentId) {
          clearTimeout(call.timeoutId);
          const peerId = call.caller === userId ? call.receiver : call.caller;
          const peerSocketId = getReceiverSocketId(peerId);
          if (peerSocketId) {
            io.to(peerSocketId).emit("call:ended", { appointmentId });
          }
          delete pendingCalls[callId];
          return;
        }
      }
    });

    // --- WebRTC signaling ---

    socket.on("webrtc:offer", ({ to, offer }) => {
      const targetSocketId = getReceiverSocketId(to);
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:offer", {
          from: userId,
          offer,
        });
      }
    });

    socket.on("webrtc:answer", ({ to, answer }) => {
      const targetSocketId = getReceiverSocketId(to);
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:answer", {
          from: userId,
          answer,
        });
      }
    });

    socket.on("webrtc:ice-candidate", ({ to, candidate }) => {
      const targetSocketId = getReceiverSocketId(to);
      if (targetSocketId) {
        io.to(targetSocketId).emit("webrtc:ice-candidate", {
          from: userId,
          candidate,
        });
      }
    });

    // --- Disconnect cleanup ---

    socket.on("disconnect", () => {
      console.log(`User disconnected: ${socket.userName} (${userId})`);
      delete userSocketMap[userId];

      // End active calls
      for (const [callId, call] of Object.entries(activeCalls)) {
        if (call.caller === userId || call.receiver === userId) {
          const peerId = call.caller === userId ? call.receiver : call.caller;
          const peerSocketId = getReceiverSocketId(peerId);
          if (peerSocketId) {
            io.to(peerSocketId).emit("call:ended", {
              appointmentId: call.appointmentId,
            });
          }
          delete activeCalls[callId];
        }
      }

      // Clear pending calls
      for (const [callId, call] of Object.entries(pendingCalls)) {
        if (call.caller === userId || call.receiver === userId) {
          clearTimeout(call.timeoutId);
          const peerId = call.caller === userId ? call.receiver : call.caller;
          const peerSocketId = getReceiverSocketId(peerId);
          if (peerSocketId) {
            io.to(peerSocketId).emit("call:ended", {
              appointmentId: call.appointmentId,
            });
          }
          delete pendingCalls[callId];
        }
      }

      // Broadcast updated online users
      io.emit("getOnlineUsers", Object.keys(userSocketMap));
    });
  });

  return io;
}

module.exports = { initializeSocket, getReceiverSocketId };
