import 'package:flutter/material.dart';

class GasTechColors {
  static const red = Color(0xFFD32F2F);
  static const redDark = Color(0xFFB71C1C);
  static const black = Color(0xFF111111);
  static const white = Color(0xFFFFFFFF);
  static const surface = Color(0xFFF4F4F5);
  static const darkBg = Color(0xFF0E0E10);
  static const darkCard = Color(0xFF1C1C1F);
}

ThemeData buildGasTechTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    colorScheme: ColorScheme.fromSeed(
      seedColor: GasTechColors.red,
      primary: GasTechColors.red,
      surface: GasTechColors.white,
    ),
    scaffoldBackgroundColor: GasTechColors.surface,
    appBarTheme: const AppBarTheme(
      backgroundColor: GasTechColors.black,
      foregroundColor: GasTechColors.white,
      elevation: 0,
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: GasTechColors.red,
        foregroundColor: GasTechColors.white,
        minimumSize: const Size.fromHeight(48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      ),
    ),
  );
}

ThemeData buildGasTechDarkTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: ColorScheme.fromSeed(
      seedColor: GasTechColors.red,
      brightness: Brightness.dark,
      primary: GasTechColors.red,
      surface: GasTechColors.darkCard,
    ),
    scaffoldBackgroundColor: GasTechColors.darkBg,
    cardColor: GasTechColors.darkCard,
    appBarTheme: const AppBarTheme(
      backgroundColor: GasTechColors.black,
      foregroundColor: GasTechColors.white,
      elevation: 0,
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: GasTechColors.red,
        foregroundColor: GasTechColors.white,
        minimumSize: const Size.fromHeight(48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      ),
    ),
  );
}
