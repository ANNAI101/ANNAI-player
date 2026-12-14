import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PlatformId } from '../services/platforms';

export interface Account {
  platform: PlatformId;
  nickname: string;
  /** 平台内的数字 ID，可留空 */
  uid?: string;
  /** 头像地址，可留空 */
  avatar?: string;
  at: number;
}

interface AccountState {
  /** 当前生效的账号（= 当前在线平台） */
  account: Account | null;
  /** 各平台各自留一份，切平台不用重新登录 */
  accounts: Partial<Record<PlatformId, Account>>;
  login: (input: Omit<Account, 'at'>) => Account;
  /** 切到另一个已登录的平台，不重新登录 */
  activate: (platform: PlatformId) => void;
  logout: () => void;
  setAvatar: (avatar?: string) => void;
}

export const useAccountStore = create<AccountState>()(
  persist(
    (set, get) => ({
      account: null,
      accounts: {},
      login: (input) => {
        const account: Account = {
          platform: input.platform,
          nickname: input.nickname.trim().slice(0, 16),
          uid: input.uid?.trim() || undefined,
          avatar: input.avatar || undefined,
          at: Date.now(),
        };
        set({ account, accounts: { ...get().accounts, [account.platform]: account } });
        return account;
      },
      activate: (platform) => {
        const target = get().accounts[platform];
        if (!target) return;
        set({ account: target });
      },
      logout: () => {
        const current = get().account;
        const accounts = { ...get().accounts };
        if (current) delete accounts[current.platform];
        set({ account: null, accounts });
      },
      setAvatar: (avatar) => {
        const account = get().account;
        if (!account) return;
        const next = { ...account, avatar };
        set({ account: next, accounts: { ...get().accounts, [account.platform]: next } });
      },
    }),
    {
      name: 'annai.account.v1',
      version: 2,
      // 老版本只存了一个 account，升上来时把它挂到对应平台
      migrate: (persisted: any) => {
        const account = persisted?.account ?? null;
        return {
          account,
          accounts: account ? { [account.platform]: account } : {},
        };
      },
    },
  ),
);
