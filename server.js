tiktokConnection.on('gift', (data) => {
  // Streak ရှိတဲ့ gift ဖြစ်ပြီး မပြီးသေးရင် ခဏစောင့်မယ်
  if (data.giftType === 1 && !data.repeatEnd) {
    return;
  }

  const payload = {
    type: 'tiktok_gift',
    username: data.uniqueId || 'viewer',
    nickname: data.nickname || data.uniqueId || 'Viewer',
    giftName: data.giftName || 'Gift',
    repeatCount: data.repeatCount || 1,
    diamondCount: data.diamondCount || 1,
    avatarUrl: data.profilePictureUrl || ''
  };

  console.log('Gift received:', payload.username, payload.giftName, 'x' + payload.repeatCount);

  // ချိတ်ဆက်ထားတဲ့ WebSocket client အားလုံးဆီ ပို့မယ်
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
    }
  });
});
