import { useCookies } from 'vue3-cookies'
import { useKuberoStore } from './stores/kubero'
import io from 'socket.io-client';

export const useSocketIO = (token: string) => {
    let socketOptions = {
        autoConnect: true,
        auth: {}
    };

    // Do not use authentication when token is empty
    if (token !== '') {
        socketOptions.auth = {
            token: token,
        };
        //console.log('socket.io auth :::: ', token);
    }

    const socket = io(socketOptions);
    return {
        socket,
    }
}

// Layout and page modules can finish loading in either order on a deep link.
export function dashboardSocket() {
  const { kubero } = useKuberoStore()
  if (!kubero.socket) {
    const { cookies } = useCookies()
    kubero.socket = useSocketIO(cookies.get('kubero.JWT_TOKEN')).socket
  }
  return kubero.socket
}
