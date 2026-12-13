import { useEffect } from 'react';
import { DriverApp } from './driverApp/DriverApp';
import { Landing } from './driverApp/Landing';
import { driverConnection, useDriverConnection } from './driverApp/store';

/**
 * A connected libhmk or RongYuan board gets the driver workspace. Otherwise
 * the OpenHE start screen; AULA boards go to the original OpenAula app,
 * linked from there.
 */
export function Root() {
  const conn = useDriverConnection();
  useEffect(() => {
    void driverConnection.restore();
  }, []);
  if (conn.state === 'connected')
    return (
      <DriverApp
        key={conn.driver.info.name}
        driver={conn.driver}
        reconnecting={conn.reconnecting ?? false}
      />
    );
  return <Landing />;
}
