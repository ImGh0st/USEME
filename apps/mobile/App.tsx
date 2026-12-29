import React from 'react';
import { SafeAreaView, StatusBar, StyleSheet, Text, View } from 'react-native';

export default function App() {
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#172238" />
      <View style={styles.hero}>
        <View style={styles.mark}><Text style={styles.markText}>u<Text style={styles.dot}>·</Text></Text></View>
        <Text style={styles.brand}>useme.</Text>
        <Text style={styles.tagline}>Your Need. Their Skills. Our Responsibility.</Text>
        <Text style={styles.title}>A world of skills.{ '\n' }Responsibility in every connection.</Text>
        <Text style={styles.body}>The native client scaffold is ready for the shared USEME API and design system.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#172238' },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'flex-start', paddingHorizontal: 28 },
  mark: { width: 54, height: 54, borderRadius: 18, backgroundColor: '#735cf4', alignItems: 'center', justifyContent: 'center' },
  markText: { color: '#fff', fontSize: 35, fontWeight: '900' },
  dot: { color: '#d3ceff' },
  brand: { color: '#fff', fontSize: 30, fontWeight: '800', marginTop: 16 },
  tagline: { color: '#a9b4ca', fontSize: 11, marginTop: 7, letterSpacing: 1 },
  title: { color: '#fff', fontSize: 36, lineHeight: 43, fontWeight: '800', marginTop: 58 },
  body: { color: '#a9b4ca', fontSize: 14, lineHeight: 22, marginTop: 17, maxWidth: 310 },
});
