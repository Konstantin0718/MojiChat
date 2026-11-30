import axios, { AxiosInstance } from 'axios';
import * as FileSystem from 'expo-file-system/legacy';
import { API_URL } from '../config';
import { clearAuthToken, getAuthToken, setAuthToken } from './tokenStore';

class ApiService {
  private api: AxiosInstance;
  private token: string | null = null;
  private onUnauthorized: (() => void) | null = null;

  constructor() {
    this.api = axios.create({
      baseURL: `${API_URL}/api`,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Request interceptor to add token
    this.api.interceptors.request.use(
      async (config) => {
        if (!this.token) {
          this.token = await getAuthToken();
        }
        if (this.token) {
          config.headers.Authorization = `Bearer ${this.token}`;
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response interceptor for error handling
    this.api.interceptors.response.use(
      (response) => response,
      async (error) => {
        const status = error?.response?.status;
        const url = String(error?.config?.url || '');
        if (status === 401 && !url.includes('/auth/login')) {
          await this.logout();
          this.onUnauthorized?.();
        }
        return Promise.reject(error);
      }
    );
  }

  setUnauthorizedHandler(handler: () => void) {
    this.onUnauthorized = handler;
  }

  async setToken(token: string) {
    this.token = token;
    await setAuthToken(token);
  }

  async logout() {
    this.token = null;
    await clearAuthToken();
  }

  async logoutAll() {
    await this.api.post('/auth/logout-all');
  }

  // Auth
  async register(email: string, password: string, name: string) {
    const response = await this.api.post('/auth/register', { email, password, name });
    if (response.data.token) {
      await this.setToken(response.data.token);
    }
    return response.data;
  }

  async login(email: string, password: string) {
    const response = await this.api.post('/auth/login', { email, password });
    if (response.data.token) {
      await this.setToken(response.data.token);
    }
    return response.data;
  }

  async loginWithFirebase(idToken: string) {
    const response = await this.api.post('/auth/firebase', { id_token: idToken });
    if (response.data.token) {
      await this.setToken(response.data.token);
    }
    return response.data;
  }

  async getMe() {
    const response = await this.api.get('/auth/me');
    return response.data;
  }

  async logoutApi(endpoints?: string[]) {
    const body = endpoints && endpoints.length ? { endpoints } : {};
    try {
      if (endpoints && endpoints.length) {
        await this.api.delete('/notifications/unsubscribe', { data: { endpoints } });
      }
    } catch (e) {}
    try {
      await this.api.post('/auth/logout', body);
    } catch (e) {}
    await this.logout();
  }

  // Users
  async searchUsers(query: string) {
    const response = await this.api.get(`/users/search?q=${encodeURIComponent(query)}`);
    return response.data;
  }

  async updateLanguage(language: string) {
    const response = await this.api.put('/users/language', { preferred_language: language });
    return response.data;
  }

  async updateProfile(formData: FormData) {
    const response = await this.api.put('/users/profile', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async getInviteLink() {
    const response = await this.api.get('/users/invite-link');
    return response.data;
  }

  async joinViaInvite(inviteCode: string) {
    const response = await this.api.post(`/users/join/${inviteCode}`);
    return response.data;
  }

  async deleteMessage(messageId: string) {
    const response = await this.api.delete(`/messages/${messageId}`);
    return response.data;
  }

  async heartbeat() {
    try {
      await this.api.post('/users/heartbeat');
    } catch (e) {}
  }

  // Conversations
  async getConversations() {
    const response = await this.api.get('/conversations');
    return response.data;
  }

  async getConversation(id: string) {
    const response = await this.api.get(`/conversations/${id}`);
    return response.data;
  }

  async createConversation(participantIds: string[], name?: string, isGroup: boolean = false) {
    const response = await this.api.post('/conversations', {
      participant_ids: participantIds,
      name,
      is_group: isGroup,
    });
    return response.data;
  }

  // Messages
  async getMessages(conversationId: string, limit: number = 50) {
    const response = await this.api.get(`/conversations/${conversationId}/messages?limit=${limit}`);
    return response.data;
  }

  async markConversationRead(conversationId: string, messageId: string) {
    const response = await this.api.post(`/conversations/${conversationId}/read`, {
      message_id: messageId,
    });
    return response.data;
  }

  async sendMessage(conversationId: string, content: string, messageType: string = 'text', fileUrlOrData?: any) {
    const fileData = typeof fileUrlOrData === 'string' ? { file_url: fileUrlOrData } : (fileUrlOrData || {});
    const response = await this.api.post(`/conversations/${conversationId}/messages`, {
      content,
      message_type: messageType,
      ...fileData,
    });
    return response.data;
  }

  async translate(text: string, targetLanguage: string) {
    const response = await this.api.post('/translate', { text, target_language: targetLanguage });
    return response.data;
  }


  async setTyping(conversationId: string, isTyping: boolean) {
    await this.api.post(`/conversations/${conversationId}/typing`, { is_typing: isTyping });
  }

  async getTyping(conversationId: string) {
    const response = await this.api.get(`/conversations/${conversationId}/typing`);
    return response.data;
  }

  // Files
  async uploadFile(uri: string, fileName?: string, mimeType?: string) {
    const name = fileName || uri.split('/').pop() || 'file';
    const type = mimeType || 'application/octet-stream';
    let uploadUri = uri;
    let copiedTo: string | null = null;
    try {
      if (!uri.startsWith('file://')) {
        const safeName = name.replace(/[^\w.\-]+/g, '_').slice(-80) || 'upload';
        copiedTo = `${FileSystem.cacheDirectory}upload-${Date.now()}-${safeName}`;
        await FileSystem.copyAsync({ from: uri, to: copiedTo });
        uploadUri = copiedTo;
      }
      const formData = new FormData();
      formData.append('file', {
        uri: uploadUri,
        name,
        type,
      } as any);

      const response = await this.api.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    } finally {
      if (copiedTo) {
        await FileSystem.deleteAsync(copiedTo, { idempotent: true }).catch(() => undefined);
      }
    }
  }

  async uploadVoice(base64Data: string, duration: number) {
    const response = await this.api.post('/voice/upload', {
      audio_data: base64Data,
      duration,
    });
    return response.data;
  }

  // Reactions
  async addReaction(messageId: string, emoji: string) {
    const response = await this.api.post(`/messages/${messageId}/reactions`, { emoji });
    return response.data;
  }

  async removeReaction(messageId: string, emoji: string) {
    const response = await this.api.delete(
      `/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`
    );
    return response.data;
  }

  // Calls
  async initiateCall(conversationId: string, isVideo: boolean) {
    const response = await this.api.post('/calls/initiate', {
      conversation_id: conversationId,
      is_video: isVideo,
    });
    return response.data;
  }

  async joinCall(callId: string) {
    const response = await this.api.post(`/calls/${callId}/join`);
    return response.data;
  }

  async endCall(callId: string) {
    const response = await this.api.post(`/calls/${callId}/end`);
    return response.data;
  }

  async getActiveCalls() {
    const response = await this.api.get('/calls/active');
    return response.data;
  }

  async sendSignal(callId: string, type: string, data: any, targetUserId?: string) {
    const response = await this.api.post(`/calls/${callId}/signal`, {
      type,
      data,
      target_user_id: targetUserId,
    });
    return response.data;
  }

  async getSignals(callId: string) {
    const response = await this.api.get(`/calls/${callId}/signals`);
    return response.data;
  }

  // Search
  async searchMessages(query: string, conversationId?: string) {
    let url = `/search/messages?q=${encodeURIComponent(query)}`;
    if (conversationId) {
      url += `&conversation_id=${conversationId}`;
    }
    const response = await this.api.get(url);
    return response.data;
  }

  async searchConversations(query: string) {
    const response = await this.api.get(`/search/conversations?q=${encodeURIComponent(query)}`);
    return response.data;
  }

  // Notifications
  async subscribePush(token: string, deviceId?: string) {
    const response = await this.api.post('/notifications/subscribe', {
      endpoint: token,
      keys: { expo: true },
      device_id: deviceId,
    });
    return response.data;
  }

  async subscribeFcm(fcmToken: string, deviceId?: string) {
    const response = await this.api.post('/notifications/subscribe-fcm', {
      fcm_token: fcmToken,
      device_id: deviceId,
    });
    return response.data;
  }

  async getNotifications() {
    const response = await this.api.get('/notifications');
    return response.data;
  }

  // Blocked Users
  async getBlockedUsers() {
    const response = await this.api.get('/users/blocked');
    return response.data;
  }

  async blockUser(userId: string) {
    const response = await this.api.post(`/users/${userId}/block`);
    return response.data;
  }

  async unblockUser(userId: string) {
    const response = await this.api.delete(`/users/${userId}/block`);
    return response.data;
  }

  // Status/Stories
  async getStatuses() {
    const response = await this.api.get('/statuses');
    return response.data;
  }

  async createStatus(data: { content_type: string; text_content?: string; background_color?: string; file_url?: string }) {
    const response = await this.api.post('/statuses', data);
    return response.data;
  }

  async viewStatus(statusId: string) {
    const response = await this.api.post(`/statuses/${statusId}/view`);
    return response.data;
  }

  // Message forwarding
  async forwardMessage(messageId: string, conversationIds: string[]) {
    const response = await this.api.post(`/messages/${messageId}/forward`, {
      conversation_ids: conversationIds,
    });
    return response.data;
  }

  // Password Reset
  async forgotPassword(email: string) {
    const response = await this.api.post('/auth/forgot-password', { email });
    return response.data;
  }

  async resetPassword(token: string, newPassword: string) {
    const response = await this.api.post('/auth/reset-password', {
      token,
      new_password: newPassword,
    });
    return response.data;
  }

  // Email Verification
  async sendVerificationEmail(email: string) {
    const response = await this.api.post('/auth/send-verification', { email });
    return response.data;
  }

  async verifyEmail(token: string) {
    const response = await this.api.get(`/auth/verify-email/${token}`);
    return response.data;
  }

  // Phone Authentication
  async sendPhoneCode(phoneNumber: string) {
    const response = await this.api.post('/auth/phone/send-code', {
      phone_number: phoneNumber,
    });
    return response.data;
  }

  async verifyPhoneCode(phoneNumber: string, code: string, name?: string) {
    const response = await this.api.post('/auth/phone/verify', {
      phone_number: phoneNumber,
      verification_code: code,
      name,
    });
    if (response.data.token) {
      this.setToken(response.data.token);
    }
    return response.data;
  }

  // Utilities
  async getLanguages() {
    const response = await this.api.get('/languages');
    return response.data;
  }

  async getStickers() {
    const response = await this.api.get('/stickers');
    return response.data;
  }
}

export const api = new ApiService();
