(function (global) {
  const SCHOOLS_DIRECTORY = [
    // ==================== ANEKAL TALUK ====================
    {
      region: 'Anekal Taluk',
      name: 'RK Township Public School, Yarandahalli',
      location: 'RK Township, Yarandahalli, Bommasandra, Anekal Taluk, Bengaluru Urban',
      lat: 12.8118,
      lng: 77.6859
    },
    {
      region: 'Anekal Taluk',
      name: 'RK Township Vidya Mandir High School, Yarandahalli',
      location: 'RK Township Phase 2, Yarandahalli Main Rd, Anekal Taluk, Bengaluru Urban',
      lat: 12.8122,
      lng: 77.6872
    },
    {
      region: 'Anekal Taluk',
      name: 'RK International School, RK Township / Yarandahalli',
      location: 'RK Township, Yarandahalli Main Road, Bommasandra, Anekal Taluk',
      lat: 12.8126,
      lng: 77.6881
    },
    {
      region: 'Anekal Taluk',
      name: 'New Cambridge Public High School, Yarandahalli',
      location: 'Yarandahalli, Near RK Township & Bommasandra Link Rd, Anekal Taluk',
      lat: 12.8112,
      lng: 77.6868
    },
    {
      region: 'Anekal Taluk',
      name: 'Vedadri School, Hennagara / Anekal Taluk',
      location: 'Hennagara Cross, Jigani-Chandapura Rd, Anekal Taluk, Bengaluru Urban',
      lat: 12.7852,
      lng: 77.6578
    },
    {
      region: 'Anekal Taluk',
      name: 'St. Thomas Public School, Anekal Taluk',
      location: 'Hennagara - Chandapura Main Rd, Anekal Taluk, Bengaluru Urban',
      lat: 12.7896,
      lng: 77.6725
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Yarandahalli',
      location: 'Yarandahalli, Near Ganesha Temple, Anekal Taluk, Bengaluru Urban',
      lat: 12.8095,
      lng: 77.6845
    },
    {
      region: 'Anekal Taluk',
      name: 'Government Higher Primary School, Yarandahalli',
      location: 'Yarandahalli Village Center, Near Ganesha Temple, Anekal Taluk',
      lat: 12.8087,
      lng: 77.6832
    },
    {
      region: 'Anekal Taluk',
      name: 'Yarandahalli Little Angels Convent & Primary School',
      location: 'Yarandahalli - RK Township Rd, Bommasandra Post, Anekal Taluk',
      lat: 12.8104,
      lng: 77.6852
    },
    {
      region: 'Anekal Taluk',
      name: 'Sri Saraswathi Vidya Niketan, Yarandahalli',
      location: 'Yarandahalli Cross, Near RK Township, Anekal Taluk, Bengaluru Urban',
      lat: 12.8134,
      lng: 77.6890
    },
    {
      region: 'Anekal Taluk',
      name: 'BTL Public School, Bommasandra / Yarandahalli',
      location: 'Bommasandra Link Rd, Near Yarandahalli, Anekal Taluk',
      lat: 12.8152,
      lng: 77.6905
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Huskur (Anekal Taluk)',
      location: 'Huskur Gate, Near Bommasandra & Electronic City, Anekal Taluk',
      lat: 12.8394,
      lng: 77.6992
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Haragadde',
      location: 'Haragadde Village, Jigani Hobli, Anekal Taluk',
      lat: 12.7718,
      lng: 77.6305
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Mayasandra',
      location: 'Mayasandra, Attibele Hobli, Anekal Taluk, Bengaluru Urban',
      lat: 12.7582,
      lng: 77.7524
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Neraluru',
      location: 'Neraluru Gate, Hosur Road, Attibele Hobli, Anekal Taluk',
      lat: 12.7854,
      lng: 77.7542
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Samanduru',
      location: 'Samanduru, Kasaba Hobli, Anekal Taluk, Bengaluru Urban',
      lat: 12.7285,
      lng: 77.6745
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Indlawadi',
      location: 'Indlawadi, Kasaba Hobli, Anekal Taluk, Bengaluru Urban',
      lat: 12.7082,
      lng: 77.6485
    },
    {
      region: 'Anekal Taluk',
      name: 'St. Francis de Sales (SFS) School, Hebbagodi',
      location: 'Hebbagodi, Electronic City Post, Anekal Taluk, Bengaluru Urban',
      lat: 12.8321,
      lng: 77.6778
    },
    {
      region: 'Anekal Taluk',
      name: 'BGS Public School, Anekal',
      location: 'Anekal - Chandapura Main Rd, Anekal Taluk, Bengaluru Urban',
      lat: 12.7226,
      lng: 77.6974
    },
    {
      region: 'Anekal Taluk',
      name: 'Spurthy Global School, Marsur / Anekal',
      location: 'Marsur Village, Anekal - Chandapura Rd, Anekal Taluk',
      lat: 12.7485,
      lng: 77.7015
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Hennagara',
      location: 'Masthenahalli Dinne, Hennagara, Anekal Taluk, Bengaluru Urban',
      lat: 12.7825,
      lng: 77.6510
    },
    {
      region: 'Anekal Taluk',
      name: 'Government Higher Primary School, Hennagara',
      location: 'Hennagara Village Main Rd, Anekal Taluk, Bengaluru Urban',
      lat: 12.7819,
      lng: 77.6524
    },
    {
      region: 'Anekal Taluk',
      name: 'Hennagara Vidya Niketan Public School',
      location: 'Hennagara Gate, Near Lake View, Anekal Taluk, Bengaluru Urban',
      lat: 12.7841,
      lng: 77.6548
    },
    {
      region: 'Anekal Taluk',
      name: 'Government Higher Primary School, Masthenahalli',
      location: 'Masthenahalli, Hennagara Post, Anekal Taluk, Bengaluru Urban',
      lat: 12.7808,
      lng: 77.6534
    },
    {
      region: 'Anekal Taluk',
      name: "St. Joseph's High School, Anekal Town",
      location: 'Anekal-Hosur Rd, Anekal Town, Anekal Taluk, Bengaluru Urban',
      lat: 12.7124,
      lng: 77.6982
    },
    {
      region: 'Anekal Taluk',
      name: 'Sri Chaitanya Techno School, Chandapura',
      location: 'Chandapura - Anekal Rd, Anekal Taluk, Bengaluru Urban',
      lat: 12.7995,
      lng: 77.7024
    },
    {
      region: 'Anekal Taluk',
      name: 'Narayana e-Techno School, Bommasandra',
      location: 'Bommasandra, Hosur Road, Anekal Taluk, Bengaluru Urban',
      lat: 12.8189,
      lng: 77.6895
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Jigani',
      location: 'Jigani Town, Near Bus Stop, Anekal Taluk, Bengaluru Urban',
      lat: 12.7832,
      lng: 77.6435
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Kachanayakanahalli',
      location: 'Kachanayakanahalli, Bommasandra Post, Anekal Taluk',
      lat: 12.8054,
      lng: 77.6788
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Muthanallur',
      location: 'Muthanallur Cross, Sarjapur Hobli, Anekal Taluk',
      lat: 12.8521,
      lng: 77.7345
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Anekal Town',
      location: 'Anekal Town, Near Taluk Office, Anekal Taluk, Bengaluru Urban',
      lat: 12.7112,
      lng: 77.6959
    },
    {
      region: 'Anekal Taluk',
      name: 'Kittur Rani Chennamma Residential School, Anekal',
      location: 'Anekal Town, Near Bus Stand, Anekal Taluk, Bengaluru Urban',
      lat: 12.7105,
      lng: 77.6956
    },
    {
      region: 'Anekal Taluk',
      name: "St. Philomena's Public School, Jigani",
      location: 'Jigani APC Circle, Anekal Taluk, Bengaluru Urban',
      lat: 12.7848,
      lng: 77.6412
    },
    {
      region: 'Anekal Taluk',
      name: 'Sri Sai PU College & High School, Chandapura',
      location: 'Chandapura Circle, Hosur Main Road, Anekal Taluk, Bengaluru Urban',
      lat: 12.8018,
      lng: 77.7052
    },
    {
      region: 'Anekal Taluk',
      name: 'Vidya Vikas High School, Attibele',
      location: 'Attibele Main Road, Anekal Taluk, Bengaluru Urban',
      lat: 12.7795,
      lng: 77.7712
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Bommasandra',
      location: 'Bommasandra Industrial Area, Anekal Taluk, Bengaluru Urban',
      lat: 12.8165,
      lng: 77.6924
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Hebbagodi',
      location: 'Hebbagodi, Hosur Road, Anekal Taluk, Bengaluru Urban',
      lat: 12.8286,
      lng: 77.6805
    },
    {
      region: 'Anekal Taluk',
      name: 'Lorven Public School, Chandapura',
      location: 'Anekal-Chandapura Main Road, Anekal Taluk, Bengaluru Urban',
      lat: 12.7734,
      lng: 77.7012
    },
    {
      region: 'Anekal Taluk',
      name: 'Delhi Public School Bengaluru East (Sarjapur Hobli)',
      location: 'Sulikunte, Sarjapur Hobli, Anekal Taluk, Bengaluru Urban',
      lat: 12.8576,
      lng: 77.7862
    },
    {
      region: 'Anekal Taluk',
      name: 'Treamis World School, Hulimangala',
      location: 'Hulimangala, Near Electronic City, Anekal Taluk, Bengaluru Urban',
      lat: 12.8234,
      lng: 77.6498
    },
    {
      region: 'Anekal Taluk',
      name: 'Ebenezer International School, Electronic City',
      location: 'Singena Agrahara, Anekal Taluk, Bengaluru Urban',
      lat: 12.8331,
      lng: 77.6752
    },
    {
      region: 'Anekal Taluk',
      name: 'Government PU College, Dommasandra',
      location: 'Dommasandra Circle, Sarjapur Hobli, Anekal Taluk',
      lat: 12.8858,
      lng: 77.7521
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Bannerghatta',
      location: 'Bannerghatta Circle, Jigani Hobli, Anekal Taluk',
      lat: 12.8004,
      lng: 77.5778
    },
    {
      region: 'Anekal Taluk',
      name: 'Suryanagar Public School, Iggalur',
      location: 'Suryanagar Phase 1, Chandapura, Anekal Taluk',
      lat: 12.7905,
      lng: 77.7002
    },
    {
      region: 'Anekal Taluk',
      name: 'Government High School, Marsur',
      location: 'Marsur Gate, Anekal-Chandapura Rd, Anekal Taluk',
      lat: 12.7426,
      lng: 77.7008
    },

    // ==================== BENGALURU URBAN ====================
    {
      region: 'Bengaluru Urban',
      name: 'National Public School, Electronic City',
      location: 'Electronic City Phase 2, Bengaluru Urban',
      lat: 12.8452,
      lng: 77.6765
    },
    {
      region: 'Bengaluru Urban',
      name: "Mount Carmel Women's College, Vasanth Nagar",
      location: 'Palace Road, Vasanth Nagar, Bengaluru Urban',
      lat: 12.9879,
      lng: 77.5882
    },
    {
      region: 'Bengaluru Urban',
      name: 'Bengaluru National High School, Basavanagudi',
      location: 'Basavanagudi, Bengaluru Urban',
      lat: 12.9489,
      lng: 77.5735
    },
    {
      region: 'Bengaluru Urban',
      name: 'Karnataka Pre-University College, Jayanagar',
      location: 'Jayanagar 4th Block, Bengaluru Urban',
      lat: 12.9299,
      lng: 77.5824
    },
    {
      region: 'Bengaluru Urban',
      name: 'Vidya Mandir Public School, Malleshwaram',
      location: 'Malleshwaram 11th Cross, Bengaluru Urban',
      lat: 13.0031,
      lng: 77.5643
    },
    {
      region: 'Bengaluru Urban',
      name: 'National Public School, Indiranagar',
      location: '12th Main, HAL 2nd Stage, Indiranagar, Bengaluru Urban',
      lat: 12.9784,
      lng: 77.6408
    },
    {
      region: 'Bengaluru Urban',
      name: "Bishop Cotton Girls' School, St. Marks Road",
      location: 'St. Marks Road, Shanthala Nagar, Bengaluru Urban',
      lat: 12.9721,
      lng: 77.5995
    },
    {
      region: 'Bengaluru Urban',
      name: "Baldwin Girls' High School, Richmond Town",
      location: 'Richmond Road, Bengaluru Urban',
      lat: 12.9648,
      lng: 77.6012
    },
    {
      region: 'Bengaluru Urban',
      name: 'Sophia High School, Palace Road',
      location: 'Palace Road, High Grounds, Bengaluru Urban',
      lat: 12.9841,
      lng: 77.5858
    },
    {
      region: 'Bengaluru Urban',
      name: 'Cluny Convent High School, Malleshwaram',
      location: '11th Main, Malleshwaram, Bengaluru Urban',
      lat: 13.0067,
      lng: 77.5698
    },
    {
      region: 'Bengaluru Urban',
      name: 'BMS College of Engineering, Basavanagudi',
      location: 'Bull Temple Road, Basavanagudi, Bengaluru Urban',
      lat: 12.9410,
      lng: 77.5655
    },
    {
      region: 'Bengaluru Urban',
      name: 'Kendriya Vidyalaya, Hebbal',
      location: 'Sadashivanagar / Hebbal Bellary Rd, Bengaluru Urban',
      lat: 13.0358,
      lng: 77.5970
    },
    {
      region: 'Bengaluru Urban',
      name: 'Kendriya Vidyalaya, Yelahanka',
      location: 'Yelahanka New Town, Bengaluru Urban',
      lat: 13.1007,
      lng: 77.5963
    },
    {
      region: 'Bengaluru Urban',
      name: 'Government Girls High School, Kengeri',
      location: 'Kengeri Satellite Town, Bengaluru Urban',
      lat: 12.9077,
      lng: 77.4852
    },

    // ==================== BENGALURU RURAL ====================
    {
      region: 'Bengaluru Rural',
      name: 'Morarji Desai Residential School, Devanahalli',
      location: 'Devanahalli Town, Bengaluru Rural, Karnataka',
      lat: 13.2472,
      lng: 77.7124
    },
    {
      region: 'Bengaluru Rural',
      name: 'Akash International School, Devanahalli',
      location: 'Prasannahalli Road, Devanahalli, Bengaluru Rural',
      lat: 13.2368,
      lng: 77.7058
    },
    {
      region: 'Bengaluru Rural',
      name: 'Government High School, Doddaballapura',
      location: 'Doddaballapura Town, Bengaluru Rural, Karnataka',
      lat: 13.2925,
      lng: 77.5389
    },
    {
      region: 'Bengaluru Rural',
      name: 'Jawahar Navodaya Vidyalaya, Doddaballapura',
      location: 'Melekote Cross, Doddaballapura, Bengaluru Rural',
      lat: 13.3108,
      lng: 77.5624
    },
    {
      region: 'Bengaluru Rural',
      name: 'Chinmaya Vidyalaya, Doddaballapura',
      location: 'Bengaluru-Hindupur Rd, Doddaballapura, Bengaluru Rural',
      lat: 13.2856,
      lng: 77.5472
    },
    {
      region: 'Bengaluru Rural',
      name: 'Government PU College & High School, Nelamangala',
      location: 'Nelamangala Town, BH Road, Bengaluru Rural',
      lat: 13.0997,
      lng: 77.3936
    },
    {
      region: 'Bengaluru Rural',
      name: "St. Claret School, Nelamangala",
      location: 'Kunigal Circle, Nelamangala, Bengaluru Rural',
      lat: 13.0942,
      lng: 77.3865
    },
    {
      region: 'Bengaluru Rural',
      name: 'Government High School, Hoskote',
      location: 'Hoskote Town, Old Madras Rd, Bengaluru Rural',
      lat: 13.0707,
      lng: 77.7981
    },
    {
      region: 'Bengaluru Rural',
      name: 'Citizen Public School, Hoskote',
      location: 'Chintamani Road, Hoskote, Bengaluru Rural',
      lat: 13.0764,
      lng: 77.7912
    },
    {
      region: 'Bengaluru Rural',
      name: 'Government High School, Vijayapura (Devanahalli)',
      location: 'Vijayapura Town, Devanahalli Taluk, Bengaluru Rural',
      lat: 13.2952,
      lng: 77.8015
    }
  ];

  global.GirlSafeSchools = SCHOOLS_DIRECTORY;
})(window);
