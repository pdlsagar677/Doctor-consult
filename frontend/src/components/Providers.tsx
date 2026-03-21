'use client'
import { userAuthStore } from "@/store/authStore";
import { connectSocket, disconnectSocket, getSocket } from "@/lib/socket";
import { useCallStore } from "@/store/callStore";
import { useEffect } from "react";
import CallOverlay from "@/components/call/CallOverlay";

export function Providers({children} : {children:React.ReactNode}) {
    const {fetchProfile,token} =  userAuthStore();
    const setupCallListeners = useCallStore((s) => s.setupCallListeners);
    const removeCallListeners = useCallStore((s) => s.removeCallListeners);

    useEffect(() => {
        if(token){
            fetchProfile();
        }
    },[token,fetchProfile]);

    // Connect socket and set up call listeners when authenticated
    useEffect(() => {
        if(!token) return;

        const socket = connectSocket(token);

        // Set up listeners once connected
        const onConnect = () => {
            setupCallListeners();
        };

        if (socket.connected) {
            setupCallListeners();
        } else {
            socket.on("connect", onConnect);
        }

        return () => {
            socket.off("connect", onConnect);
            removeCallListeners();
            disconnectSocket();
        }
    },[token]);

    return (
        <>
            {children}
            <CallOverlay />
        </>
    );
}
