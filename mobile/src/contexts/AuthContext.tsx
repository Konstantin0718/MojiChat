import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { api } from '../services/api';
import { googleFirebaseIdToken, signOutGoogleAndFirebase } from '../services/googleAuth';
import { getAuthToken } from '../services/tokenStore';
import { notificationService } from '../services/notifications';
import { User } from '../types';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  offline: boolean;
  retryAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (updates: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    api.setUnauthorizedHandler(() => {
      setUser(null);
      setOffline(false);
    });
    checkAuth();
  }, []);

  // Heartbeat to keep online status
  useEffect(() => {
    if (!user) return;

    const interval = setInterval(() => {
      api.heartbeat();
    }, 30000);

    return () => clearInterval(interval);
  }, [user]);

  const checkAuth = async () => {
    try {
      const token = await getAuthToken();
      if (token) {
        const userData = await api.getMe();
        setUser(userData);
        setOffline(false);
        
        // Register for push notifications (non-blocking)
        try { await notificationService.registerForPushNotifications(); } catch (_) {}
      }
    } catch (error: any) {
      const status = error?.response?.status;
      if (status === 401) {
        setOffline(false);
        setUser(null);
        await api.logout();
      } else {
        setOffline(true);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    const response = await api.login(email, password);
    setUser(response);
    
    // Register for push notifications (non-blocking)
    try { await notificationService.registerForPushNotifications(); } catch (_) {}
  };

  const loginWithGoogle = async () => {
    const idToken = await googleFirebaseIdToken();
    const response = await api.loginWithFirebase(idToken);
    setUser(response);
    try { await notificationService.registerForPushNotifications(); } catch (_) {}
  };

  const register = async (email: string, password: string, name: string) => {
    const response = await api.register(email, password, name);
    setUser(response);
    
    // Register for push notifications (non-blocking)
    try { await notificationService.registerForPushNotifications(); } catch (_) {}
  };

  const logout = async () => {
    const endpoints = notificationService.currentEndpoints();
    notificationService.clearLocalTokens();
    await api.logoutApi(endpoints);
    await signOutGoogleAndFirebase();
    setUser(null);
    await notificationService.clearAllNotifications();
  };

  const updateUser = (updates: Partial<User>) => {
    if (user) {
      setUser({ ...user, ...updates });
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        offline,
        retryAuth: checkAuth,
        login,
        loginWithGoogle,
        register,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
