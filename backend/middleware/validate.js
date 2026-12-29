function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validatePhotoData(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Invalid student photo format.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, value: '' };
  }
  if (trimmed.length > 5500000) {
    return { valid: false, error: 'Student photo is too large (max ~4 MB).' };
  }
  if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return { valid: false, error: 'Student photo must be a valid PNG, JPEG, WEBP, or GIF image.' };
  }
  return { valid: true, value: trimmed };
}

function validateStudentPayload(body) {
  const errors = [];
  const studentName = cleanString(body?.student_name);
  const studentCode = cleanString(body?.student_code).toUpperCase();
  const className = cleanString(body?.class_name);
  const fatherName = cleanString(body?.father_name);
  const motherName = cleanString(body?.mother_name);
  const rawParentName = cleanString(body?.parent_name);
  const parentName =
    rawParentName ||
    [fatherName, motherName].filter(Boolean).join(' & ');
  const phoneNumber = cleanString(body?.phone_number);
  const motherPhone = cleanString(body?.mother_phone);
  const parentEmail = cleanString(body?.email);
  const deviceId = cleanString(body?.device_id);
  const genderRaw = cleanString(body?.gender || 'Girl');
  const institutionRaw = cleanString(body?.institution_level || 'School');
  const locationDetails = cleanString(body?.location_details);
  const status = cleanString(body?.status || 'ACTIVE').toUpperCase();
  const photoCheck = validatePhotoData(body?.photo_data);

  const genderMap = { girl: 'Girl', female: 'Girl', boy: 'Boy', male: 'Boy', other: 'Other' };
  const gender = genderMap[genderRaw.toLowerCase()];
  if (!gender) {
    errors.push('Gender must be Girl, Boy, or Other.');
  }

  const instMap = { school: 'School', college: 'College' };
  const institutionLevel = instMap[institutionRaw.toLowerCase()];
  if (!institutionLevel) {
    errors.push('Institution level must be School or College.');
  }

  const institutionName = cleanString(body?.institution_name);
  const bloodGroup = cleanString(body?.blood_group).toUpperCase();
  const homeAddress = cleanString(body?.home_address);
  const grade = cleanString(body?.grade);
  const marks = cleanString(body?.marks);
  const badges = cleanString(body?.badges);
  const extraInfo = cleanString(body?.extra_info);

  if (institutionName.length > 250) {
    errors.push('School / College name must be at most 250 characters.');
  }
  if (bloodGroup.length > 20) {
    errors.push('Blood group is too long.');
  }
  if (homeAddress.length > 500) {
    errors.push('Home address must be at most 500 characters.');
  }
  if (grade.length > 80) {
    errors.push('Grade must be at most 80 characters.');
  }
  if (marks.length > 120) {
    errors.push('Marks must be at most 120 characters.');
  }
  if (badges.length > 500) {
    errors.push('Badges must be at most 500 characters.');
  }
  if (extraInfo.length > 2000) {
    errors.push('Extra information must be at most 2000 characters.');
  }

  if (locationDetails.length > 300) {
    errors.push('Location details must be at most 300 characters.');
  }

  if (studentName.length < 2 || studentName.length > 200) {
    errors.push('Student name must be between 2 and 200 characters.');
  }
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(studentCode)) {
    errors.push('Student ID must be 2-40 characters (letters, numbers, - or _).');
  }
  if (className.length < 1 || className.length > 120) {
    errors.push('Class must be between 1 and 120 characters.');
  }
  if (parentName.length < 2 || parentName.length > 200) {
    errors.push('Parent name (Father or Mother) must be between 2 and 200 characters.');
  }
  const digitsOnly = phoneNumber.replace(/[^0-9]/g, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 25) {
    errors.push('Parent phone number must contain at least 10 digits.');
  }
  if (motherPhone) {
    const mDigits = motherPhone.replace(/[^0-9]/g, '');
    if (mDigits.length < 10 || mDigits.length > 25) {
      errors.push('Mother / Alternate phone number must contain at least 10 digits.');
    }
  }
  if (parentEmail.length > 160) {
    errors.push('Parent email is too long.');
  }
  if (deviceId.length > 80) {
    errors.push('Device ID must be at most 80 characters.');
  }
  if (!['ACTIVE', 'INACTIVE'].includes(status)) {
    errors.push('Status must be ACTIVE or INACTIVE.');
  }
  if (!photoCheck.valid) {
    errors.push(photoCheck.error);
  }

  let latitude = null;
  let longitude = null;
  const hasLat = body?.latitude !== undefined && body?.latitude !== null && String(body.latitude).trim() !== '';
  const hasLng = body?.longitude !== undefined && body?.longitude !== null && String(body.longitude).trim() !== '';
  if (hasLat || hasLng) {
    if (!hasLat || !hasLng) {
      errors.push('Both latitude and longitude are required when specifying location.');
    } else {
      const coords = validateCoordinates(body.latitude, body.longitude);
      if (!coords.valid) {
        errors.push(coords.error);
      } else {
        latitude = coords.latitude;
        longitude = coords.longitude;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      student_name: studentName,
      student_code: studentCode,
      class_name: className,
      gender,
      institution_level: institutionLevel,
      institution_name: institutionName,
      blood_group: bloodGroup,
      home_address: homeAddress,
      grade,
      marks,
      badges,
      extra_info: extraInfo,
      parent_name: parentName,
      father_name: fatherName || parentName,
      mother_name: motherName,
      phone_number: phoneNumber,
      mother_phone: motherPhone,
      email: parentEmail,
      device_id: deviceId,
      photo_data: photoCheck.value,
      photo_provided: body?.photo_data !== undefined,
      latitude,
      longitude,
      location_details: locationDetails,
      status
    }
  };
}

function validateActivityPayload(body) {
  const errors = [];
  const studentId = parsePositiveInt(body?.student_id);
  const title = cleanString(body?.title);
  const category = cleanString(body?.category || 'SPORTS').toUpperCase();
  const venueName = cleanString(body?.venue_name);
  const activityDate = cleanString(body?.activity_date);
  const activityTime = cleanString(body?.activity_time);
  const achievement = cleanString(body?.achievement);
  const status = cleanString(body?.status || 'UPCOMING').toUpperCase();
  const pointsRaw = body?.points === undefined || body?.points === '' ? 15 : Number(body.points);

  if (!studentId) {
    errors.push('Valid student_id is required.');
  }
  if (title.length < 2 || title.length > 250) {
    errors.push('Activity title must be between 2 and 250 characters.');
  }
  if (!['SPORTS', 'CULTURAL', 'STEM_TECH', 'NCC_NSS', 'ARTS_DEBATE', 'FIELD_TRIP'].includes(category)) {
    errors.push('Invalid activity category.');
  }
  if (venueName.length < 2 || venueName.length > 250) {
    errors.push('Venue / location name must be between 2 and 250 characters.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(activityDate)) {
    errors.push('Activity date must be in YYYY-MM-DD format.');
  }
  if (activityTime.length > 40) {
    errors.push('Activity time is too long.');
  }
  if (!Number.isFinite(pointsRaw) || pointsRaw < 0 || pointsRaw > 10000) {
    errors.push('Points must be between 0 and 10000.');
  }
  if (achievement.length > 250) {
    errors.push('Achievement must be at most 250 characters.');
  }
  if (!['UPCOMING', 'ONGOING', 'COMPLETED'].includes(status)) {
    errors.push('Activity status must be UPCOMING, ONGOING, or COMPLETED.');
  }

  let latitude = null;
  let longitude = null;
  const hasLat = body?.latitude !== undefined && body?.latitude !== null && String(body.latitude).trim() !== '';
  const hasLng = body?.longitude !== undefined && body?.longitude !== null && String(body.longitude).trim() !== '';
  if (hasLat || hasLng) {
    if (!hasLat || !hasLng) {
      errors.push('Both latitude and longitude are required when specifying venue coordinates.');
    } else {
      const coords = validateCoordinates(body.latitude, body.longitude);
      if (!coords.valid) {
        errors.push(coords.error);
      } else {
        latitude = coords.latitude;
        longitude = coords.longitude;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      student_id: studentId,
      title,
      category,
      venue_name: venueName,
      latitude,
      longitude,
      activity_date: activityDate,
      activity_time: activityTime,
      points: Math.round(pointsRaw),
      achievement,
      status
    }
  };
}

function validateCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, error: 'Latitude must be a valid number between -90 and 90.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { valid: false, error: 'Longitude must be a valid number between -180 and 180.' };
  }
  return { valid: true, latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) };
}

function validateSafeZonePayload(body) {
  const errors = [];
  const zoneName = cleanString(body?.zone_name);
  const coords = validateCoordinates(body?.latitude, body?.longitude);
  const radius = Number(body?.radius_meters);
  const isActive = body?.is_active === undefined ? 1 : body.is_active ? 1 : 0;

  if (zoneName.length < 2 || zoneName.length > 100) {
    errors.push('Safe zone name must be between 2 and 100 characters.');
  }
  if (!coords.valid) {
    errors.push(coords.error);
  }
  if (!Number.isFinite(radius) || radius < 50 || radius > 50000) {
    errors.push('Radius must be between 50 and 50000 meters.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      zone_name: zoneName,
      latitude: coords.latitude,
      longitude: coords.longitude,
      radius_meters: Math.round(radius),
      is_active: isActive
    }
  };
}

function validateLoginPayload(body) {
  const username = cleanString(body?.username);
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!username || username.length > 60 || !password || password.length > 128) {
    return { valid: false, error: 'Valid username and password are required.' };
  }
  return { valid: true, username, password };
}

function validatePasswordChange(body) {
  const currentPassword = typeof body?.current_password === 'string' ? body.current_password : '';
  const newPassword = typeof body?.new_password === 'string' ? body.new_password : '';
  if (!currentPassword) {
    return { valid: false, error: 'Current password is required.' };
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return { valid: false, error: 'New password must be between 8 and 128 characters.' };
  }
  return { valid: true, currentPassword, newPassword };
}

function validateCredentialsChange(body) {
  const currentPassword = typeof body?.current_password === 'string' ? body.current_password : '';
  const newUsername = cleanString(body?.new_username);
  const newPassword = typeof body?.new_password === 'string' ? body.new_password : '';
  const fullName = cleanString(body?.full_name);

  if (!currentPassword) {
    return { valid: false, error: 'Current password is required.' };
  }
  if (!newUsername && !newPassword && !fullName) {
    return { valid: false, error: 'Enter a new username or a new password to update.' };
  }
  if (newUsername && !/^[A-Za-z0-9._@-]{3,40}$/.test(newUsername)) {
    return {
      valid: false,
      error: 'Username must be 3-40 characters (letters, numbers, ., _, -, @).'
    };
  }
  if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
    return { valid: false, error: 'New password must be between 6 and 128 characters.' };
  }
  if (fullName && fullName.length > 120) {
    return { valid: false, error: 'Full name must be at most 120 characters.' };
  }
  return { valid: true, currentPassword, newUsername, newPassword, fullName };
}

function parsePositiveInt(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

module.exports = {
  cleanString,
  validatePhotoData,
  validateStudentPayload,
  validateActivityPayload,
  validateCoordinates,
  validateSafeZonePayload,
  validateLoginPayload,
  validatePasswordChange,
  validateCredentialsChange,
  parsePositiveInt
};
